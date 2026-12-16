/* Análisis con la cámara dentro del móvil del paciente (app real y demo de GitHub Pages).
 *
 * Es el mismo análisis que hace el servidor en /ws/serie, pero ejecutado en el móvil, así que la
 * imagen de la cámara no sale del teléfono (serie_movil.js solo envía el resultado y, si el paciente
 * quiere, el vídeo):
 *  - MediaPipe para JavaScript (PoseLandmarker, modelo «full», el mismo que model_complexity=1 en
 *    Python) calcula los 33 puntos del cuerpo de cada fotograma.
 *  - Pyodide (Python en WebAssembly) ejecuta SIN CAMBIOS motor.py y modulos/*.py con esos puntos,
 *    gracias a motor_navegador.py (el código llega en /static/py.json, ver codigo_navegador.py), que sustituye mediapipe, cv2 y database.
 *  - Lo que los módulos dibujan (esqueleto, marcador, barra de progreso…) se pinta en un lienzo.
 * Todo sale de la propia app (/static/vendor/, ver scripts/descargar_analizador.py): el móvil no se conecta a
 * terceros. La primera vez descarga ~35 MB; después quedan en el móvil y el análisis funciona sin internet.
 * Si el servidor no tiene esa carpeta (instalación a medias), se usan las direcciones de origen.
 */
(() => {
  "use strict";
  const VENDOR = "/static/vendor/";
  const PROPIO = {
    pyodide: location.origin + VENDOR + "pyodide-0.26.4/", vision: location.origin + VENDOR + "mediapipe-0.10.14",
    modelo: location.origin + VENDOR + "mediapipe-0.10.14/pose_landmarker_full.task",
  };
  const ORIGEN = {
    pyodide: "https://cdn.jsdelivr.net/pyodide/v0.26.4/full/", vision: "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14",
    modelo: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task",
  };

  const cargarScript = (src) => new Promise((ok, mal) => {
    const s = document.createElement("script");
    s.src = src; s.onload = ok; s.onerror = () => mal(new Error("No se ha podido descargar " + src));
    document.head.appendChild(s);
  });

  /* Descarga los ficheros y los deja en la caché del móvil, avisando del porcentaje. Devuelve de dónde cargarlos. */
  let descarga = null, pct = 0;
  const oyentes = new Set();
  function descargar() {
    if (descarga) return descarga;
    descarga = (async () => {
      const r = await fetch(VENDOR + "lista.json");
      if (r.status === 404) return ORIGEN;
      if (!r.ok) throw new Error("No se ha podido descargar el análisis");
      const lista = await r.json(), total = lista.reduce((a, f) => a + f.bytes, 0);
      let hecho = 0;
      const sumar = (n) => {
        hecho += n;
        const nuevo = Math.min(100, Math.floor((100 * hecho) / total));
        if (nuevo !== pct) { pct = nuevo; oyentes.forEach((f) => f(pct)); }
      };
      await Promise.all(lista.map(async (f) => {
        const resp = await fetch(VENDOR + f.ruta);
        if (!resp.ok) throw new Error("No se ha podido descargar " + f.ruta);
        const lector = resp.body.getReader();
        for (; ;) { const { done, value } = await lector.read(); if (done) break; sumar(value.length); }
      }));
      return PROPIO;
    })();
    descarga.catch(() => { descarga = null; pct = 0; });
    return descarga;
  }

  let preparado = null;
  function preparar(progreso = () => { }) {
    if (preparado) return preparado;
    preparado = (async () => {
      const decir = (n) => progreso(n < 100 ? `Descargando el análisis… ${n} % (solo la primera vez)` : "Preparando el análisis…");
      oyentes.add(decir);
      decir(pct);
      let origen;
      try { origen = await descargar(); } finally { oyentes.delete(decir); }
      progreso("Preparando el análisis…");
      const python = (async () => {
        await cargarScript(origen.pyodide + "pyodide.js");
        const py = await window.loadPyodide({ indexURL: origen.pyodide });
        await py.loadPackage("numpy");
        // Código del TFG tal cual (motor.py, ejercicios.py, config.py, modulos/) + los sustitutos
        const ficheros = await fetch("/static/py.json").then((r) => r.json());
        const mkdir = (c) => { try { py.FS.mkdir(c); } catch (_) { } };
        mkdir("/app"); mkdir("/datos");
        for (const [ruta, codigo] of Object.entries(ficheros)) {
          let carpeta = "/app";
          for (const p of ruta.split("/").slice(0, -1)) { carpeta += "/" + p; mkdir(carpeta); }
          py.FS.writeFile("/app/" + ruta, codigo);
        }
        py.runPython("import sys; sys.path.insert(0, '/app'); import motor_navegador");
        return py;
      })();
      const pose = (async () => {
        const { FilesetResolver, PoseLandmarker } = await import(origen.vision + "/vision_bundle.mjs");
        const archivos = await FilesetResolver.forVisionTasks(origen.vision + "/wasm");
        const opciones = (delegate) => ({
          baseOptions: { modelAssetPath: origen.modelo, delegate }, runningMode: "VIDEO", numPoses: 1,
          minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5,
        });
        // CPU: en móviles la GPU (WebGL) a veces pierde el contexto a mitad de serie
        return PoseLandmarker.createFromOptions(archivos, opciones("CPU"));
      })();
      const [py, detector] = await Promise.all([python, pose]);
      const motor = py.pyimport("motor_navegador");
      progreso("");
      return { py, detector, motor };
    })();
    preparado.catch(() => { preparado = null; });  // si falla (sin conexión…), se puede reintentar
    return preparado;
  }

  // Pinta en el lienzo lo que el módulo ha dibujado con cv2 (colores en RGB, como el fotograma)
  function pintarOrdenes(ctx, ordenes) {
    const rgb = (c) => `rgb(${c[0]},${c[1]},${c[2]})`;
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    for (const o of ordenes) {
      if (o[0] === "t") {
        const [, texto, x, y, escala, color, grosor, ancho] = o;
        ctx.save();
        ctx.font = `${grosor >= 2 ? 700 : 500} ${Math.max(8, Math.round(escala * 30))}px system-ui, -apple-system, sans-serif`;
        ctx.textBaseline = "alphabetic";
        const medido = ctx.measureText(texto).width;
        ctx.translate(x, y);
        if (medido > ancho) ctx.scale(ancho / medido, 1);  // mismo ancho que con la fuente de OpenCV
        ctx.lineWidth = 3; ctx.strokeStyle = "rgba(0,0,0,.55)"; ctx.strokeText(texto, 0, 0);
        ctx.fillStyle = rgb(color); ctx.fillText(texto, 0, 0);
        ctx.restore();
      } else if (o[0] === "r") {
        const [, x1, y1, x2, y2, color, grosor] = o;
        if (grosor < 0) { ctx.fillStyle = rgb(color); ctx.fillRect(x1, y1, x2 - x1, y2 - y1); }
        else { ctx.strokeStyle = rgb(color); ctx.lineWidth = grosor; ctx.strokeRect(x1, y1, x2 - x1, y2 - y1); }
      } else if (o[0] === "l") {
        const [, x1, y1, x2, y2, color, grosor] = o;
        ctx.strokeStyle = rgb(color); ctx.lineWidth = grosor;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      } else if (o[0] === "c") {
        const [, x, y, r, color, grosor] = o;
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
        if (grosor < 0) { ctx.fillStyle = rgb(color); ctx.fill(); }
        else { ctx.strokeStyle = rgb(color); ctx.lineWidth = grosor; ctx.stroke(); }
      }
    }
  }

  const puntos = (lista) => lista.map((p) => [p.x, p.y, p.z, p.visibility ?? 1]);

  // Una serie: procesar(lienzo) analiza el fotograma que hay en el lienzo y dibuja encima
  function nuevaSerie({ py, detector, motor }, ejercicio, nivel, pacienteId, nombre) {
    motor.nueva_serie(ejercicio, nivel, pacienteId, nombre);
    let ultimo = 0;
    return {
      procesar(lienzo) {
        const t = Math.max(ultimo + 1, Math.round(performance.now()));
        ultimo = t;
        const r = detector.detectForVideo(lienzo, t);
        const hay = r.landmarks && r.landmarks.length && r.worldLandmarks && r.worldLandmarks.length;
        const datos = JSON.parse(motor.procesar(lienzo.width, lienzo.height,
          JSON.stringify(hay ? [puntos(r.landmarks[0]), puntos(r.worldLandmarks[0])] : null)));
        pintarOrdenes(lienzo.getContext("2d"), datos.ordenes);
        delete datos.ordenes;
        return datos;
      },
      finalizar() { return JSON.parse(motor.finalizar()); },
    };
  }

  // Al elegir un ejercicio se va descargando, para no hacer esperar al empezar la serie (salvo con ahorro de datos)
  function adelantar() {
    if (navigator.connection && navigator.connection.saveData) return;
    descargar().catch(() => { });
  }

  window.AnalisisNavegador = { preparar, nuevaSerie, adelantar };
})();
