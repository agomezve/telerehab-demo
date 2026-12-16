/* Serie analizada en el móvil del paciente (app real con servidor).
 *
 * Se comporta como el WebSocket de /ws/serie (mismos mensajes), así que app.js no cambia su lógica:
 *  - Los fotogramas se analizan aquí (analisis.js: MediaPipe para JavaScript + los mismos módulos de
 *    Python con Pyodide). La imagen de la cámara no sale del teléfono.
 *  - Al terminar se envían al servidor solo el resultado y el informe (POST /api/serie) y, si el
 *    paciente lo permite en «Mi cuenta», el vídeo de la serie para su fisioterapeuta.
 *  - Si no hay conexión al terminar, el resultado se guarda en el móvil y se manda la próxima vez que se
 *    abre la app (cada serie lleva una clave: aunque llegue dos veces, el servidor la guarda una).
 *  - Si el móvil no puede preparar el análisis (navegador antiguo, sin memoria, sin conexión para
 *    descargarlo la primera vez), se pasa sin que se note al análisis en el servidor (/ws/serie).
 * En la demo de GitHub Pages no se usa: demo.js tiene su propia versión que guarda en el navegador.
 */
(() => {
  "use strict";
  if (window.DEMO) return;
  const WS = window.WebSocket;

  // ─── Series que no se pudieron enviar: [{clave, usuario, momento, datos, valoracion}] ───
  const CLAVE = "series-pendientes";
  const leerPendientes = () => { try { return JSON.parse(localStorage.getItem(CLAVE)) || []; } catch (_) { return []; } };
  const guardarPendientes = (l) => { try { l.length ? localStorage.setItem(CLAVE, JSON.stringify(l)) : localStorage.removeItem(CLAVE); return true; } catch (_) { return false; } };
  const nuevaClave = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

  async function enviar(token, ruta, opciones, intentos = 3) {
    for (let i = 1; ; i++) {
      try {
        const r = await fetch(ruta, { ...opciones, headers: { Authorization: "Bearer " + token, ...(opciones.headers || {}) } });
        const d = await r.json().catch(() => ({}));
        if (r.ok) return d;
        if (r.status < 500) throw Object.assign(new Error(d.detalle || "No se ha podido guardar la serie"), { final: true, estado: r.status });
      } catch (e) { if (e.final || i >= intentos) throw e; }
      await new Promise((ok) => setTimeout(ok, 1500 * i));
    }
  }
  const json = (datos) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(datos) });
  const enviarSerie = (token, s, intentos) => enviar(token, "/api/serie",
    json({ ...s.datos, clave: s.clave, hace_s: Math.max(0, Math.round((Date.now() - s.momento) / 1000)) }), intentos);

  class SerieMovil {
    constructor(direccion, token, { compartirVideo = false, ejemplo = false, usuario = null } = {}) {
      this.direccion = direccion; this.token = token; this.compartirVideo = compartirVideo;
      this.ejemplo = ejemplo; this.usuario = usuario;
      const url = new URL(direccion, location.href);
      this.ejercicio = url.searchParams.get("ejercicio"); this.nivel = url.searchParams.get("nivel");
      this.readyState = 0; this.binaryType = "arraybuffer";
      this.cola = []; this.fin = false; this.serie = null; this.trabajando = false; this.marcas = []; this.errores = 0; this.remoto = null;
      setTimeout(() => { this.readyState = 1; this.onopen && this.onopen(); this._preparar(); }, 0);
    }
    _emitir(data) { !this.cerrado && this.onmessage && this.onmessage({ data }); }
    _error(mensaje) { this.fin = true; this._emitir(JSON.stringify({ estado: "error", mensaje })); this.readyState = 3; }
    _mensaje(texto) { const m = document.getElementById("mensaje"); if (m && texto != null) m.textContent = texto; }

    async _preparar() {
      const entrada = document.getElementById("entrada");
      const pausado = entrada && !entrada.srcObject && !entrada.paused;
      if (pausado) entrada.pause();
      let motor;
      try {
        if (!window.AnalisisNavegador) throw new Error("sin análisis");
        motor = await window.AnalisisNavegador.preparar((t) => !this.fin && this._mensaje(t));
      } catch (_) {
        if (pausado) entrada.play().catch(() => { });
        return this._alServidor();
      }
      if (this.fin) return;
      this._mensaje("");
      if (pausado) entrada.play().catch(() => { });
      this.serie = window.AnalisisNavegador.nuevaSerie(motor, this.ejercicio, this.nivel, 0, "paciente");
      this._bucle();
    }

    // Plan B: el análisis de siempre en el servidor. Se reenvían los mensajes tal cual.
    _alServidor() {
      if (this.fin) return;
      const ws = this.remoto = new WS(this.direccion);
      ws.binaryType = "arraybuffer";
      ws.onopen = () => { const c = this.cola; this.cola = []; c.forEach((d) => ws.send(d)); };
      ws.onmessage = (ev) => this._emitir(ev.data);
      ws.onerror = () => this.onerror && this.onerror();
      ws.onclose = () => { this.readyState = 3; };
    }

    send(datos) {
      if (this.remoto) {
        if (this.remoto.readyState === 1) this.remoto.send(datos); else if (datos !== "stop") this.cola.push(datos);
        return;
      }
      if (this.fin) return;
      if (datos === "stop") return this.serie ? this._terminar("detenido") : this._error("Serie cancelada antes de empezar.");
      this.cola.push(datos);
      this._bucle();
    }

    _grabador(lienzo) {
      if (this.grabador !== undefined) return;
      this.grabador = null; this.trozos = [];
      if (!this.compartirVideo) return;  // si no se comparte, ni se graba
      try {
        const tipo = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t));
        const g = new MediaRecorder(lienzo.captureStream(15), tipo ? { mimeType: tipo, videoBitsPerSecond: 1200000 } : {});
        g.ondataavailable = (e) => e.data && e.data.size && this.trozos.push(e.data);
        g.start(1000);
        this.inicioVideo = Date.now();
        this.grabador = g;
      } catch (_) { this.grabador = null; }
    }

    async _bucle() {
      if (this.trabajando || !this.serie) return;
      this.trabajando = true;
      try {
        while (this.cola.length && !this.fin) {
          const datos = this.cola.shift();
          const imagen = await createImageBitmap(new Blob([datos], { type: "image/jpeg" }));
          const c = this.lienzo || (this.lienzo = document.createElement("canvas"));
          if (c.width !== imagen.width || c.height !== imagen.height) { c.width = imagen.width; c.height = imagen.height; }
          c.getContext("2d").drawImage(imagen, 0, 0);
          imagen.close && imagen.close();
          const m = this.serie.procesar(c);
          this._grabador(c);
          // En qué segundo del vídeo se contó cada error: el fisio salta directamente a él
          if (m.errores > this.errores && this.grabador) this.marcas.push({ t: Math.round((Date.now() - this.inicioVideo) / 100) / 10, texto: m.consejo || "" });
          this.errores = m.errores;
          const url = c.toDataURL("image/jpeg", 0.8), bin = atob(url.slice(url.indexOf(",") + 1));
          const jpeg = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) jpeg[i] = bin.charCodeAt(i);
          this._emitir(jpeg.buffer);
          this._emitir(JSON.stringify(m));
          if (m.estado === "completado" || m.estado === "cortafuegos") { this._terminar(m.estado); break; }
        }
      } catch (e) {
        console.error(e);
        if (!this.fin) this._error("Ha fallado el análisis en este móvil. Inténtalo de nuevo.");
      } finally { this.trabajando = false; }
    }

    async _terminar(resultado) {
      if (this.fin) return;
      this.fin = true;
      const fin = this.serie.finalizar();
      const video = await new Promise((ok) => {
        const g = this.grabador;
        if (!g || g.state === "inactive") return ok(null);
        g.onstop = () => ok(this.trozos.length ? new Blob(this.trozos, { type: g.mimeType || "video/webm" }) : null);
        g.stop();
      });
      const s = fin.sesion || {};
      const fin_ = { estado: "guardado", resultado, repeticiones: s.repeticiones || 0, errores: s.errores || 0 };
      const acabar = (extra = {}) => {
        this._emitir(JSON.stringify({ ...fin_, ...extra }));
        this.readyState = 3;
      };
      if (this.ejemplo) return acabar();
      const serie = { clave: nuevaClave(), usuario: this.usuario, momento: Date.now(), valoracion: null,
        datos: { ejercicio: this.ejercicio, nivel: this.nivel, repeticiones: fin_.repeticiones, errores: fin_.errores,
          profundidad_media: s.profundidad_media ?? null, observaciones: s.observaciones || "", informe: fin.informe || "", marcas: video ? this.marcas : [] } };
      let guardada;
      try { guardada = await enviarSerie(this.token, serie, 2); }
      catch (e) {
        if (e.final && e.estado !== 401) return this._error(e.message);
        if (!guardarPendientes([...leerPendientes(), serie])) return this._error("No hay conexión y no se ha podido guardar la serie en el móvil.");
        return acabar({ pendiente: serie.clave });
      }
      // El vídeo se manda en segundo plano: el paciente no espera y puede seguir con la siguiente serie
      if (video) enviar(this.token, `/api/serie/video?fecha=${encodeURIComponent(guardada.fecha)}`,
        { method: "POST", headers: { "Content-Type": video.type.split(";")[0] }, body: video }, 3)
        .then(() => avisar("Vídeo enviado a tu fisioterapeuta"), () => avisar("El vídeo no se ha podido enviar. Los resultados sí están guardados."));
      acabar({ fecha: guardada.fecha });
    }

    close() {
      if (this.remoto) { try { this.remoto.close(); } catch (_) { } return; }
      if (!this.fin && this.serie) this._terminar("detenido");
      this.fin = true; this.readyState = 3;
    }
  }

  // Durante una serie no se interrumpe con avisos
  const avisar = (texto) => { if (typeof aviso === "function" && !document.querySelector(".directo")) aviso(texto); };

  /* Manda las series que quedaron en el móvil. Solo las del paciente que ha entrado. */
  let enviando = false;
  SerieMovil.reenviar = async (token, usuario) => {
    const mias = leerPendientes().filter((s) => s.usuario === usuario);
    if (enviando || !mias.length || !token) return;
    enviando = true;
    let n = 0;
    try {
      for (const s of mias) {
        let hecha;
        try { hecha = await enviarSerie(token, s, 1); }
        catch (e) { if (e.final && e.estado === 400) hecha = {}; else break; }  // mal formada: no se reintenta siempre
        const actual = leerPendientes().find((x) => x.clave === s.clave) || s;  // puede haberla valorado mientras tanto
        if (hecha.fecha) {
          n++;
          if (actual.valoracion) await enviar(token, "/api/valoracion", json({ ...actual.valoracion, fecha: hecha.fecha }), 1).catch(() => { });
        }
        guardarPendientes(leerPendientes().filter((x) => x.clave !== s.clave));
      }
    } finally { enviando = false; }
    if (n) avisar(n === 1 ? "Se ha enviado la serie que quedaba pendiente" : `Se han enviado ${n} series pendientes`);
  };
  SerieMovil.valorarPendiente = (clave, valoracion) =>
    guardarPendientes(leerPendientes().map((s) => (s.clave === clave ? { ...s, valoracion: { ...valoracion } } : s)));
  window.addEventListener("online", () => {
    try { const s = JSON.parse(localStorage.getItem("sesion")); if (s && s.rol === "paciente") SerieMovil.reenviar(s.token, s.id); } catch (_) { }
  });

  window.SerieMovil = SerieMovil;
})();
