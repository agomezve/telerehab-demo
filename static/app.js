"use strict";
/* App móvil de RehabPose (PWA). Sin dependencias: HTML + CSS + JS.
   La cámara se usa en el móvil y el análisis lo hace el servidor Python con los mismos
   módulos de ejercicio que la app de escritorio. */

// ─── Estado y utilidades ──────────────────────────────────────────────────────
const S = { token: null, usuario: null, ejercicios: null };
const app = document.getElementById("app");

const NOMBRES = {
  Propiocepcion: "Propiocepción", Bulgaras: "Sentadilla búlgara", "Peso Muerto": "Peso muerto", "Hip Thrust": "Hip thrust",
  "Press Militar": "Press militar", "Press Banca": "Press de banca", "Hombros Laterales": "Elevaciones laterales",
};
const NIVELES = [["principiante", "Principiante"], ["intermedio", "Intermedio"], ["avanzado", "Avanzado"]];
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

const nombreVisible = (n) => NOMBRES[n] || n;
// Los avisos llegan del servidor con el nombre interno del ejercicio ("Hombros Laterales"): se cambia por el visible
// Color de la serie según la proporción de errores: verde sin errores, ámbar si son pocos, rojo si abundan
const claseErrores = (s) => !s.errores ? "ok" : s.errores * 3 <= Math.max(1, s.repeticiones) ? "regular" : "mal";
const textoAviso = (t) => Object.keys(NOMBRES).reduce((acc, k) => acc.split(k).join(NOMBRES[k]), String(t ?? ""));
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// "hoy", "ayer", "12 nov" (el año solo si no es el actual)
const fechaCorta = (iso, relativa = true) => {
  const dia = iso.slice(0, 10), [a, m, d] = dia.split("-"), hoy = new Date();
  if (relativa && dia === isoLocal(hoy)) return "hoy";
  if (relativa && dia === isoLocal(new Date(hoy.getTime() - 864e5))) return "ayer";
  return `${+d} ${MESES[+m - 1]}${+a === hoy.getFullYear() ? "" : " " + a}`;
};
const diasSemana = (n) => n === 7 ? "todos los días" : `${n} ${n === 1 ? "día" : "días"} por semana`;
const mayus = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const esPorTiempo = (ej) => ej === "Plancha" || ej === "Propiocepcion";
const DIAS_CORTOS = ["L", "M", "X", "J", "V", "S", "D"];
const isoLocal = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);

// Zona del cuerpo de cada ejercicio (filtro de la biblioteca del fisio)
const ZONAS = [["todos", "Todos"], ["pierna", "Rodilla y cadera"], ["hombro", "Hombro"], ["tronco", "Tronco"], ["equilibrio", "Equilibrio"]];
const ZONA_EJ = {
  Sentadilla: "pierna", "Peso Muerto": "pierna", "Hip Thrust": "pierna", Zancadas: "pierna", Bulgaras: "pierna",
  "Press Militar": "hombro", "Press Banca": "hombro", "Hombros Laterales": "hombro", Plancha: "tronco", Propiocepcion: "equilibrio",
};
// Plantillas de plan por patología: [ejercicio, nivel, series al día, días por semana]. Son un punto de partida.
// Protocolos por lesión (web/protocolos.json): fases con ejercicios y la guía clínica en la que se basan
let _protocolos = null;
const cargarProtocolos = () => (_protocolos ||= fetch("/static/protocolos.json").then((r) => {
  if (!r.ok) throw new Error("No se han podido cargar los protocolos");
  return r.json();
}).catch((e) => { _protocolos = null; throw e; }));

// Icono de línea del sprite de index.html
const ic = (nombre, clase = "") => `<svg class="ic ${clase}" aria-hidden="true"><use href="#i-${nombre}"/></svg>`;
// Miniatura del ejercicio (fotograma del vídeo explicativo), con sello de "hecho"
function miniatura(nombreEj, hecho = false) {
  const ej = (S.ejercicios || []).find((e) => e.nombre === nombreEj);
  return `<span class="miniatura">${ej && ej.portada ? `<img src="${ej.portada}" alt="" loading="lazy">` : ic("actividad")}
    ${hecho ? `<span class="sello-ok">${ic("check")}</span>` : ""}</span>`;
}
// Avatar con la inicial y un color estable por nombre
const COLORES_AV = ["#0B6E65", "#2563EB", "#7C3AED", "#BE185D", "#C2410C", "#0E7490", "#4D7C0F", "#9333EA"];
function avatar(nombre) {
  let h = 0; for (const c of nombre) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `<span class="av" style="background:${COLORES_AV[h % COLORES_AV.length]}">${esc(nombre.slice(0, 1).toUpperCase())}</span>`;
}
const vacioHtml = (icono, texto) => `<div class="vacio"><span class="ic-vacio">${ic(icono, "gr")}</span>${texto}</div>`;
const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MESES_L = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const hoyLargo = () => { const d = new Date(); return `${DIAS[d.getDay()]}, ${d.getDate()} de ${MESES_L[d.getMonth()]}`; };

function guardar(clave, valor) { try { valor == null ? localStorage.removeItem(clave) : localStorage.setItem(clave, JSON.stringify(valor)); } catch (_) { } }
function leer(clave) { try { return JSON.parse(localStorage.getItem(clave)); } catch (_) { return null; } }

async function api(ruta, opciones = {}) {
  const r = await fetch(ruta, {
    ...opciones,
    headers: { "Content-Type": "application/json", ...(S.token ? { Authorization: "Bearer " + S.token } : {}) },
  });
  const datos = await r.json().catch(() => ({}));
  // Sesión caducada: se vuelve al login y quien llamó se queda esperando (si no, pintaría su error encima)
  if (r.status === 401 && S.token) { cerrarSesion(); aviso("Tu sesión ha caducado. Vuelve a entrar."); return new Promise(() => { }); }
  if (!r.ok) throw new Error(datos.detalle || "Error de conexión");
  return datos;
}

function aviso(texto, { accion, alPulsar } = {}) {
  const el = document.getElementById("aviso");
  el.textContent = texto; el.hidden = false;
  if (accion) {
    const b = Object.assign(document.createElement("button"), { type: "button", textContent: accion });
    b.onclick = () => { el.hidden = true; alPulsar(); };
    el.append(b);
  }
  clearTimeout(aviso.t); aviso.t = setTimeout(() => (el.hidden = true), accion ? 9000 : Math.max(2600, texto.length * 60));
}

// Pantalla de error con salida: reintentar o volver a entrar
function pintarError(e, reintentar) {
  const sinRed = e instanceof TypeError || navigator.onLine === false;
  pintar(`<main class="pantalla resultado"><h2>${sinRed ? "Sin conexión" : "No se ha podido cargar"}</h2>
    <p>${esc(sinRed ? "Comprueba la conexión a internet y vuelve a intentarlo." : e.message)}</p>
    <div class="fila-btns"><button class="btn" id="e-otra">Reintentar</button>
      <button class="btn fantasma" id="e-salir">Cerrar sesión</button></div></main>`, () => {
    document.getElementById("e-otra").onclick = reintentar;
    document.getElementById("e-salir").onclick = cerrarSesion;
  });
}

function hablar(texto) {
  if (leer("voz") === false) return;  // el paciente la ha apagado en la pantalla de la serie
  try {
    const u = new SpeechSynthesisUtterance(texto); u.lang = "es-ES";
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  } catch (_) { }
}

// Ajustes del paciente: modo persona mayor (lo activa su fisio) y si comparte los vídeos con él
function saludoHora() {
  const h = new Date().getHours();
  return h >= 6 && h < 14 ? "Buenos días" : h >= 14 && h < 21 ? "Buenas tardes" : "Buenas noches";
}

function aplicarAjustes(a) {
  S.ajustes = a || {};
  const mayor = !!S.ajustes.modo_mayor;
  document.body.classList.toggle("modo-mayor", mayor);
  guardar("modo-mayor", mayor || null);  // para pintar la app grande desde el primer momento
}
if (leer("modo-mayor")) document.body.classList.add("modo-mayor");

// ─── Navegación (con soporte del botón "atrás" del móvil) ─────────────────────
const pila = [];
let sinGuardar = false;  // cambios del plan que el fisio aún no ha guardado
function puedeSalir() {
  if (sinGuardar && !confirm("Has cambiado el plan y no lo has guardado. ¿Salir sin guardar?")) return false;
  sinGuardar = false;
  return true;
}
window.addEventListener("beforeunload", (e) => { if (sinGuardar) { e.preventDefault(); e.returnValue = ""; } });
function ir(vista, { reemplazar = false } = {}) {
  if (!puedeSalir()) return;
  if (reemplazar) pila.pop(); else history.pushState({ n: pila.length + 1 }, "");
  pila.push(vista);
  cerrarHoja(); window.scrollTo(0, 0);
  vista();
}
function volver() { history.back(); }
window.addEventListener("popstate", () => {
  if (limpiezaDirecto) { limpiezaDirecto(); }
  if (!document.getElementById("hoja").hidden) { cerrarHoja(); history.pushState({}, ""); return; }
  if (!puedeSalir()) { history.pushState({}, ""); return; }
  if (pila.length > 1) { pila.pop(); window.scrollTo(0, 0); pila[pila.length - 1](); }
  else history.pushState({}, "");
});
function inicio(vista) { if (!puedeSalir()) return; window.scrollTo(0, 0); pila.length = 0; pila.push(vista); history.replaceState({ n: 1 }, ""); vista(); }

function cabecera(titulo, { atras = true, derecha = "" } = {}) {
  return `<header class="cabecera">
    ${atras ? `<button class="btn-icono" data-atras aria-label="Volver">${ic("atras")}</button>` : ""}
    ${titulo === null ? `<span class="marca-mini"><img src="/static/icono.svg" alt="">RehabPose</span>` : `<h1>${esc(titulo)}</h1>`}${derecha}</header>`;
}
function pintar(html, alPintar) {
  app.innerHTML = html;
  app.querySelectorAll(".cabecera").forEach(ponerBotonActualizar);
  app.querySelectorAll("[data-atras]").forEach((b) => (b.onclick = volver));
  // El lector de pantalla oye el título de la pantalla nueva, no todo su contenido
  const titulo = app.querySelector("h1, h2"), anuncio = document.getElementById("anuncio");
  if (titulo && anuncio && anuncio.textContent !== titulo.textContent) anuncio.textContent = titulo.textContent;
  alPintar && alPintar();
}

// ─── Tema claro / oscuro ──────────────────────────────────────────────────────
const TEMAS = [["auto", "auto", "Automático"], ["claro", "sol", "Claro"], ["oscuro", "luna", "Oscuro"]];
function aplicarTema(tema) {
  const raiz = document.documentElement;
  if (tema === "claro" || tema === "oscuro") raiz.dataset.tema = tema; else delete raiz.dataset.tema;
  // Color de la barra del sistema (iOS/Android) acorde al tema elegido
  const oscuro = tema === "oscuro" || (tema !== "claro" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => (m.content = oscuro ? "#0B1015" : "#F4F6F9"));
}
function selectorTema() {
  const actual = leer("tema") || "auto";
  return `<h3 class="ajuste-tit">Apariencia</h3>
    <div class="segmentado tema" role="group" aria-label="Apariencia">${TEMAS.map(([id, icono, txt]) =>
    `<button type="button" data-tema="${id}" aria-pressed="${id === actual}">${ic(icono, "mini")} ${txt}</button>`).join("")}</div>`;
}
function activarSelectorTema(raiz) {
  raiz.querySelectorAll("[data-tema]").forEach((b) => (b.onclick = () => {
    guardar("tema", b.dataset.tema === "auto" ? null : b.dataset.tema);
    aplicarTema(b.dataset.tema);
    raiz.querySelectorAll("[data-tema]").forEach((x) => x.setAttribute("aria-pressed", x === b));
  }));
}
aplicarTema(leer("tema"));
matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => aplicarTema(leer("tema")));

// ─── Hoja inferior ────────────────────────────────────────────────────────────
function abrirHoja(html, alPintar) {
  const hoja = document.getElementById("hoja"), panel = hoja.querySelector(".hoja-panel");
  if (hoja.hidden) abrirHoja.origen = document.activeElement;
  document.getElementById("hoja-contenido").innerHTML = html;
  hoja.hidden = false; app.inert = true;
  const titulo = hoja.querySelector("h2");
  if (titulo) { titulo.id = "hoja-titulo"; panel.setAttribute("aria-labelledby", "hoja-titulo"); } else panel.removeAttribute("aria-labelledby");
  panel.scrollTop = 0; panel.focus({ preventScroll: true });
  hoja.querySelectorAll("[data-cerrar]").forEach((b) => (b.onclick = cerrarHoja));
  alPintar && alPintar(hoja);
}
function cerrarHoja() {
  const hoja = document.getElementById("hoja");
  hoja.querySelectorAll("video").forEach((v) => v.pause());
  const estaba = !hoja.hidden;
  hoja.hidden = true; app.inert = false;
  document.getElementById("hoja-contenido").innerHTML = "";
  if (estaba && abrirHoja.origen && abrirHoja.origen.isConnected) abrirHoja.origen.focus({ preventScroll: true });
  abrirHoja.origen = null;
}
document.addEventListener("keydown", (e) => {
  const hoja = document.getElementById("hoja");
  if (hoja.hidden) return;
  if (e.key === "Escape") return cerrarHoja();
  if (e.key !== "Tab") return;
  // El tabulador da la vuelta dentro de la hoja
  const f = [...hoja.querySelectorAll("a[href], button:not(:disabled), input:not(:disabled):not([hidden]), select, textarea, video[controls]")].filter((x) => x.offsetParent);
  if (!f.length) return e.preventDefault();
  const fuera = !f.includes(document.activeElement);
  if (e.shiftKey && (fuera || document.activeElement === f[0])) { e.preventDefault(); f[f.length - 1].focus(); }
  else if (!e.shiftKey && (fuera || document.activeElement === f[f.length - 1])) { e.preventDefault(); f[0].focus(); }
});

// ─── Login ────────────────────────────────────────────────────────────────────
function pantallaLogin() {
  pintar(`<main class="pantalla login">
    <div class="marca">
      <img src="/static/icono-192.png" alt="">
      <h1>RehabPose</h1>
      <p>Tu rehabilitación en casa, guiada por tu fisioterapeuta y corregida en tiempo real.</p>
    </div>
    <form id="f-login" autocomplete="on" novalidate>
      <div class="campo"><label for="u">Correo o código</label>
        <input id="u" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="nombre@correo.es o ABCD2345" required>
        <small class="ayuda">También vale el usuario con el que entrabas hasta ahora.</small></div>
      <div class="campo"><label for="p">Contraseña</label>
        <input id="p" name="password" type="password" autocomplete="current-password" placeholder="••••••" required></div>
      <p class="error" id="err" role="alert"></p>
      <button class="btn" type="submit">Entrar</button>
    </form>
    <p class="sello">${ic("escudo", "mini")} Tus datos de salud solo los ve tu clínica de fisioterapia</p>
    <p class="sello"><a class="enlace" href="/profesionales">¿Eres fisioterapeuta? Conoce RehabPose para tu clínica</a></p>
  </main>`, () => {
    document.getElementById("f-login").onsubmit = async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector("button"); btn.disabled = true;
      try {
        const r = await api("/api/login", { method: "POST", body: JSON.stringify({ usuario: document.getElementById("u").value, password: document.getElementById("p").value }) });
        S.token = r.token; S.usuario = r; guardar("sesion", r); S.recienEntrado = true; S.mensajeMostrado = false;
        if (r.rol === "paciente" && !r.consentimiento) inicio(pantallaConsentimiento);
        else entrar();
      } catch (err) { document.getElementById("err").textContent = err.message; btn.disabled = false; }
    };
  });
}

function cerrarSesion() {
  sinGuardar = false;
  if (S.token) fetch("/api/logout", { method: "POST", headers: { Authorization: "Bearer " + S.token } }).catch(() => { });
  S.token = null; S.usuario = null; guardar("sesion", null);
  S.pacientes = null; S.guiada = null; S.mensajeMostrado = false; S.recienEntrado = false;
  document.body.classList.remove("modo-fisio", "modo-mayor"); guardar("modo-mayor", null);
  inicio(pantallaLogin);
}

function entrar() {
  if (S.usuario.debe_cambiar) return inicio(pantallaPasswordInicial);
  document.body.classList.toggle("modo-fisio", S.usuario.rol === "fisio");
  if (S.usuario.rol === "fisio") inicio(() => fisioInicio());
  else if (!leer("bienvenida:" + S.usuario.nombre)) inicio(pantallaBienvenida);
  else inicio(() => pacienteInicio("hoy"));
}

// La contraseña inicial es la misma para todo el mundo: hasta que no se cambia no se puede usar el panel
function pantallaPasswordInicial() {
  pintar(`<main class="pantalla login">
    <div class="marca"><img src="/static/icono-192.png" alt=""><h1>Elige tu contraseña</h1>
      <p>Estás usando la contraseña inicial. Cámbiala para proteger los datos de tus pacientes.</p></div>
    <form id="f-ini" novalidate>
      <div class="campo"><label for="pi-a">Contraseña actual</label><input id="pi-a" type="password" autocomplete="current-password"></div>
      <div class="campo"><label for="pi-1">Contraseña nueva</label><input id="pi-1" type="password" autocomplete="new-password" placeholder="Mínimo 8 caracteres"></div>
      <div class="campo"><label for="pi-2">Repítela</label><input id="pi-2" type="password" autocomplete="new-password"></div>
      <p class="error" id="pi-err" role="alert"></p>
      <button class="btn" type="submit">Guardar y entrar</button>
      <button class="btn fantasma" type="button" id="pi-salir">Cerrar sesión</button>
    </form></main>`, () => {
    document.getElementById("pi-salir").onclick = cerrarSesion;
    document.getElementById("f-ini").onsubmit = async (e) => {
      e.preventDefault();
      const v = (id) => document.getElementById(id).value, btn = e.target.querySelector("button"); btn.disabled = true;
      try {
        await api(S.usuario.rol === "fisio" ? "/api/fisio/password" : "/api/mi-password",
          { method: "POST", body: JSON.stringify({ actual: v("pi-a"), nueva: v("pi-1"), nueva2: v("pi-2") }) });
        S.usuario.debe_cambiar = false; guardar("sesion", S.usuario);
        aviso("Contraseña cambiada"); entrar();
      } catch (err) { document.getElementById("pi-err").textContent = err.message; btn.disabled = false; }
    };
  });
}

// ─── Bienvenida (3 pantallas, solo la primera vez) ────────────────────────────
const PASOS_BIENVENIDA = [
  { icono: "actividad", titulo: "Así funciona", texto: "Tu fisioterapeuta te pauta los ejercicios. Tú los haces en casa delante del móvil y la app te corrige en directo.",
    puntos: [["play-circulo", "Mira el vídeo del ejercicio"], ["camara", "Hazlo delante de la cámara"], ["check-circulo", "La app cuenta y te corrige"]] },
  { icono: "movil", titulo: "Coloca bien el móvil", texto: "Para que la app te vea entero y pueda medir tus ángulos:",
    puntos: [["movil", "Apóyalo de pie a 2-3 metros, a la altura de la cadera"], ["usuario", "Que se te vea de la cabeza a los pies"], ["sol", "Buena luz y ropa ajustada"]] },
  { icono: "escudo", titulo: "Tu privacidad", texto: "Tus datos de salud son tuyos.",
    puntos: [["usuario", "Solo tu clínica ve tus resultados, y tus vídeos si tú quieres"], ["descargar", "Puedes descargar tus datos cuando quieras"], ["escudo", "Nada se usa para publicidad"]] },
];
function pantallaBienvenida(paso = 0) {
  const p = PASOS_BIENVENIDA[paso], ultimo = paso === PASOS_BIENVENIDA.length - 1;
  const terminar = () => { guardar("bienvenida:" + S.usuario.nombre, true); inicio(() => pacienteInicio("hoy")); };
  pintar(`<main class="pantalla bienvenida">
    <div class="bv-cab">${ultimo ? "" : `<button class="btn-texto" id="bv-saltar">Saltar</button>`}</div>
    <div class="bv-cuerpo">
      <div class="bv-ilustracion">${ic(p.icono)}</div>
      <h2>${p.titulo}</h2><p>${p.texto}</p>
      <ul class="bv-puntos">${p.puntos.map(([i, t]) => `<li><span class="ic-caja">${ic(i, "peq")}</span>${t}</li>`).join("")}</ul>
    </div>
    <div class="bv-pie">
      <div class="bv-puntitos" aria-label="Paso ${paso + 1} de ${PASOS_BIENVENIDA.length}">${PASOS_BIENVENIDA.map((_, i) => `<i class="${i === paso ? "on" : ""}"></i>`).join("")}</div>
      <button class="btn" id="bv-seguir">${ultimo ? "Empezar" : "Siguiente"}</button>
    </div></main>`, () => {
    document.getElementById("bv-seguir").onclick = () => (ultimo ? terminar() : pantallaBienvenida(paso + 1));
    const saltar = document.getElementById("bv-saltar");
    if (saltar) saltar.onclick = terminar;
  });
}

// ─── Consentimiento (RGPD) ────────────────────────────────────────────────────
const TEXTO_PRIVACIDAD = `
  <p>Para corregir tus ejercicios, RehabPose trata estos datos:</p>
  <ul>
    <li><b>Imagen de tu cámara</b> mientras haces una serie. La postura se analiza en tu propio móvil; si no puede, en nuestro servidor, sin guardar la imagen. Solo se guarda un vídeo si tú lo permites.</li>
    <li><b>Resultados de cada serie</b>: repeticiones, errores, ángulos, informe y el dolor o esfuerzo que indiques.</li>
    <li><b>Tus datos de paciente</b>: nombre, edad, notas de tu fisioterapeuta y, si lo pones, tu correo para entrar.</li>
  </ul>
  <p><b>Para qué:</b> solo para tu rehabilitación y para que tu fisioterapeuta siga tu evolución. No se venden ni se usan para publicidad.</p>
  <p><b>Quién los ve:</b> tú y los fisioterapeutas de tu clínica. Los vídeos, solo ellos y solo si los compartes.</p>
  <p><b>Tus derechos:</b> desde <i>Mi cuenta</i> puedes descargar tus datos, dejar de compartir los vídeos o retirar este consentimiento. Para borrarlos, pídeselo a tu fisioterapeuta.</p>
  <p><a class="enlace" href="/privacidad" target="_blank" rel="noopener">Leer la política de privacidad completa</a></p>`;

async function pantallaConsentimiento() {
  let version;
  try { version = (await api("/api/consentimiento")).version_actual; } catch (e) { return pintarError(e, pantallaConsentimiento); }
  pintar(`<main class="pantalla">${cabecera("Tu privacidad", { atras: false })}
    <div class="contenido sin-tabs">
      <div class="saludo"><h2>Antes de empezar</h2><p>Tus datos de salud son tuyos. Así es como los cuidamos.</p></div>
      <div class="tarjeta privacidad-txt">${TEXTO_PRIVACIDAD}</div>
      <label class="check"><input type="checkbox" id="acepto">
        <span>He leído la información y doy mi consentimiento para que se traten mis datos de salud con esta finalidad.</span></label>
      <label class="check"><input type="checkbox" id="acepto-video">
        <span>Opcional: quiero que se grabe el vídeo de mis series para que mi fisioterapeuta revise la técnica. Puedo cambiarlo cuando quiera en <i>Mi cuenta</i>.</span></label>
      <div class="fila-btns">
        <button class="btn" id="aceptar" disabled>Aceptar y continuar</button>
        <button class="btn fantasma" id="no">Ahora no (cerrar sesión)</button>
      </div>
    </div></main>`, () => {
    const check = document.getElementById("acepto"), boton = document.getElementById("aceptar");
    check.onchange = () => (boton.disabled = !check.checked);
    boton.onclick = async () => {
      boton.disabled = true;
      try { await api("/api/consentimiento", { method: "POST", body: JSON.stringify({ version, acepto: true, compartir_video: document.getElementById("acepto-video").checked }) }); entrar(); }
      catch (e) { aviso(e.message); boton.disabled = false; }
    };
    document.getElementById("no").onclick = cerrarSesion;
  });
}

function hojaCuentaPaciente() {
  abrirHoja(`<h2>Mi cuenta</h2>
    <div class="lista">
      <button class="item" id="c-acceso"><span class="emoji">${ic("usuario")}</span><span class="txt"><b>Cómo entro en la app</b><small id="c-codigo">Mi código y mi correo</small></span><span class="flecha">${ic("flecha")}</span></button>
      <button class="item" id="c-pass"><span class="emoji">${ic("llave")}</span><span class="txt"><b>Cambiar contraseña</b></span><span class="flecha">${ic("flecha")}</span></button>
      <button class="item" id="c-priv"><span class="emoji">${ic("escudo")}</span><span class="txt"><b>Privacidad y mis datos</b><small>Descargar, retirar consentimiento</small></span><span class="flecha">${ic("flecha")}</span></button>
    </div>
    ${bloqueAvisos()}
    <div id="bloque-video" hidden><h3 class="ajuste-tit">Vídeos de mis series</h3>
      <div class="caja-push"><div class="fila-push"><span class="txt"><b>Enviar el vídeo a mi fisioterapeuta</b>
        <small>Si está desactivado, tu fisio ve los resultados de tus series pero no el vídeo.</small></span>
        <label class="interruptor"><input type="checkbox" id="c-video" aria-label="Enviar el vídeo de cada serie a mi fisioterapeuta"><span></span></label></div></div></div>
    ${selectorTema()}
    <div class="fila-btns" style="margin-top:18px"><button class="btn secundario" id="c-salir">${ic("salir", "peq")} Cerrar sesión</button></div>`, (hoja) => {
    activarSelectorTema(hoja);
    activarAvisos(hoja, "paciente");
    api("/api/mis-ajustes").then((a) => {
      aplicarAjustes(a);
      const caja = hoja.querySelector("#bloque-video"), c = hoja.querySelector("#c-video");
      if (!caja || window.DEMO) return;
      caja.hidden = false; c.checked = a.compartir_video;
      c.onchange = async () => {
        try { aplicarAjustes(await api("/api/mis-ajustes", { method: "POST", body: JSON.stringify({ compartir_video: c.checked }) }));
          aviso(c.checked ? "Tu fisio verá el vídeo de cada serie" : "Ya no se enviarán vídeos de tus series"); }
        catch (e) { c.checked = !c.checked; aviso(e.message); }
      };
    }).catch(() => { });
    hoja.querySelector("#c-salir").onclick = () => { cerrarHoja(); cerrarSesion(); };
    hoja.querySelector("#c-pass").onclick = hojaPasswordPaciente;
    hoja.querySelector("#c-acceso").onclick = hojaAccesoPaciente;
    hoja.querySelector("#c-priv").onclick = hojaPrivacidadPaciente;
  });
}

// ─── Avisos en el móvil (Web Push) ───────────────────────────────────────────
// Solo con servidor: en la demo (/api/push/clave falla) el bloque no aparece.
const esIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const appInstalada = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
function bytesClave(b64) {
  const s = (b64 + "=".repeat((4 - b64.length % 4) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}
const HORAS_AVISO = Array.from({ length: 15 }, (_, i) => `${String(i + 8).padStart(2, "0")}:00`);

function bloqueAvisos() {
  return `<div id="avisos-push" hidden><h3 class="ajuste-tit">Avisos en el móvil</h3><div class="caja-push"></div></div>`;
}

async function activarAvisos(hoja, rol) {
  const caja = hoja.querySelector("#avisos-push");
  if (!caja) return;
  let clave;
  try { ({ clave } = await api("/api/push/clave")); } catch (_) { return; }
  const cuerpo = caja.querySelector(".caja-push");
  caja.hidden = false;
  const soporta = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (!soporta || (esIOS() && !appInstalada())) {
    cuerpo.innerHTML = `<p class="nota-push">${ic("alerta", "mini")} ${esIOS() && !appInstalada()
      ? "Para recibir avisos en el iPhone, añade la app a la pantalla de inicio (Compartir → «Añadir a pantalla de inicio») y ábrela desde allí."
      : "Este navegador no permite avisos. Prueba con la app instalada en el móvil."}</p>`;
    return;
  }
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  let estado = { activo: false, hora: "18:00", hora_fisio: "09:00" };
  if (sub) { try { estado = await api("/api/push/estado", { method: "POST", body: JSON.stringify({ endpoint: sub.endpoint }) }); } catch (_) { } }
  const activo = estado.activo && Notification.permission === "granted";
  const titulo = rol === "paciente" ? "Recordatorio de ejercicios" : "Avisos de mis pacientes";
  const explica = rol === "paciente"
    ? "Un aviso al día, solo si te quedan ejercicios."
    : `Resumen a las ${estado.hora_fisio} con quién necesita atención y aviso al momento si alguien marca dolor alto.`;
  cuerpo.innerHTML = `<div class="fila-push">
      <span class="txt"><b>${titulo}</b><small>${explica}</small></span>
      <label class="interruptor"><input type="checkbox" id="push-on" ${activo ? "checked" : ""} aria-label="${titulo}"><span></span></label>
    </div>
    ${rol === "paciente" ? `<div class="fila-push hora" ${activo ? "" : "hidden"}><span class="txt">${ic("reloj", "mini")} Avisarme a las</span>
      <select id="push-hora" aria-label="Hora del recordatorio">${HORAS_AVISO.map((h) => `<option ${h === estado.hora ? "selected" : ""}>${h}</option>`).join("")}</select></div>` : ""}
    <button class="btn fantasma" type="button" id="push-probar" ${activo ? "" : "hidden"}>Enviar un aviso de prueba</button>`;
  const interruptor = cuerpo.querySelector("#push-on"), selHora = cuerpo.querySelector("#push-hora");
  const mostrar = (on) => cuerpo.querySelectorAll(".fila-push.hora, #push-probar").forEach((el) => (el.hidden = !on));
  const suscribir = async () => {
    sub = sub || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytesClave(clave) });
    await api("/api/push/suscribir", { method: "POST", body: JSON.stringify({ suscripcion: sub.toJSON(), hora: selHora ? selHora.value : undefined }) });
  };
  interruptor.onchange = async () => {
    interruptor.disabled = true;
    try {
      if (interruptor.checked) {
        if (await Notification.requestPermission() !== "granted") throw new Error("Permite las notificaciones de RehabPose en los ajustes del móvil");
        await suscribir();
        aviso("Avisos activados");
      } else if (sub) {
        await api("/api/push/quitar", { method: "POST", body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => { });
        await sub.unsubscribe().catch(() => { });
        sub = null;
        aviso("Avisos desactivados");
      }
    } catch (e) { interruptor.checked = !interruptor.checked; aviso(e.message || "No se han podido activar los avisos"); }
    interruptor.disabled = false;
    mostrar(interruptor.checked);
  };
  if (selHora) selHora.onchange = async () => {
    try { await suscribir(); aviso(`Te avisaré a las ${selHora.value}`); } catch (e) { aviso(e.message); }
  };
  cuerpo.querySelector("#push-probar").onclick = async (ev) => {
    ev.currentTarget.disabled = true;
    try { await api("/api/push/probar", { method: "POST", body: JSON.stringify({ endpoint: sub && sub.endpoint }) }); aviso("Aviso enviado"); }
    catch (e) { aviso(e.message); }
    ev.currentTarget.disabled = false;
  };
}

const codigoBonito = (c) => (c ? `${c.slice(0, 4)} ${c.slice(4)}` : "");
async function hojaAccesoPaciente() {
  let a;
  try { a = await api("/api/mi-acceso"); } catch (e) { return aviso(e.message); }
  abrirHoja(`<h2>Cómo entro en la app</h2>
    <div class="codigo-acceso"><small>Tu código</small><b>${esc(codigoBonito(a.codigo))}</b></div>
    <form id="f-acceso" novalidate>
      <div class="campo"><label for="ac-correo">Correo (opcional)</label>
        <input id="ac-correo" type="email" autocomplete="email" maxlength="120" placeholder="nombre@correo.es" value="${esc(a.correo || "")}">
        <small class="ayuda">Si lo pones, podrás entrar con él en vez de con el código. No te mandaremos publicidad.</small></div>
      <div class="campo"><label for="ac-pass">Tu contraseña, para confirmar</label><input id="ac-pass" type="password" autocomplete="current-password"></div>
      <p class="error" id="ac-err" role="alert"></p>
      <div class="fila-btns"><button class="btn" type="submit">Guardar correo</button>
        <button class="btn fantasma" type="button" data-cerrar>Cerrar</button></div>
    </form>`, (hoja) => {
    hoja.querySelector("#f-acceso").onsubmit = async (e) => {
      e.preventDefault();
      try {
        const r = await api("/api/mi-acceso", { method: "PUT", body: JSON.stringify({ correo: hoja.querySelector("#ac-correo").value, password: hoja.querySelector("#ac-pass").value }) });
        cerrarHoja(); aviso(r.correo ? "Ya puedes entrar con tu correo" : "Correo quitado. Entra con tu código");
      } catch (err) { hoja.querySelector("#ac-err").textContent = err.message; }
    };
  });
}

function hojaPasswordPaciente() {
  abrirHoja(`<h2>Cambiar contraseña</h2>
    <form id="f-pass" novalidate>
      <div class="campo"><label for="a-act">Contraseña actual</label><input id="a-act" type="password" autocomplete="current-password"></div>
      <div class="dos-col">
        <div class="campo"><label for="a-n1">Nueva</label><input id="a-n1" type="password" autocomplete="new-password"></div>
        <div class="campo"><label for="a-n2">Repetir</label><input id="a-n2" type="password" autocomplete="new-password"></div>
      </div>
      <p class="error" id="a-err"></p>
      <div class="fila-btns"><button class="btn" type="submit">Guardar</button>
        <button class="btn fantasma" type="button" data-cerrar>Cancelar</button></div>
    </form>`, (hoja) => {
    hoja.querySelector("#f-pass").onsubmit = async (e) => {
      e.preventDefault();
      const v = (id) => hoja.querySelector(id).value;
      try {
        await api("/api/mi-password", { method: "POST", body: JSON.stringify({ actual: v("#a-act"), nueva: v("#a-n1"), nueva2: v("#a-n2") }) });
        cerrarHoja(); aviso("Contraseña cambiada");
      } catch (err) { hoja.querySelector("#a-err").textContent = err.message; }
    };
  });
}

async function hojaPrivacidadPaciente() {
  let c = {};
  try { c = await api("/api/consentimiento"); } catch (_) { }
  abrirHoja(`<h2>Privacidad y mis datos</h2>
    <div class="privacidad-txt">${TEXTO_PRIVACIDAD}</div>
    <p class="receta">${c.fecha ? `Consentimiento aceptado el ${fechaCorta(c.fecha, false)}.` : ""}</p>
    <div class="fila-btns" style="margin-top:12px">
      <button class="btn secundario" id="p-descargar">${ic("descargar", "peq")} Descargar mis datos</button>
    </div>
    <div class="zona-peligro">
      <p>Si retiras el consentimiento no se grabarán más series hasta que lo vuelvas a aceptar. Para borrar todos tus datos, pídeselo a tu fisioterapeuta.</p>
      <button class="btn borde-rojo" id="p-retirar">Retirar consentimiento</button>
    </div>`, (hoja) => {
    hoja.querySelector("#p-descargar").onclick = async () => {
      if (!window.DEMO) {  // ZIP con los datos, los informes y los vídeos
        const a = Object.assign(document.createElement("a"), { href: "/api/mis-datos.zip", download: "mis_datos_rehabpose.zip" });
        document.body.appendChild(a); a.click(); a.remove();
        return aviso("Preparando la descarga…");
      }
      try {
        const r = await fetch("/api/mis-datos", { headers: { Authorization: "Bearer " + S.token } });
        if (!r.ok) throw new Error("No se han podido descargar los datos");
        const url = URL.createObjectURL(await r.blob());
        const a = Object.assign(document.createElement("a"), { href: url, download: "mis_datos_rehabpose.json" });
        document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
      } catch (e) { aviso(e.message); }
    };
    hoja.querySelector("#p-retirar").onclick = async () => {
      if (!confirm("¿Seguro que quieres retirar tu consentimiento?")) return;
      try { await api("/api/consentimiento", { method: "DELETE" }); cerrarHoja(); inicio(pantallaConsentimiento); }
      catch (e) { aviso(e.message); }
    };
  });
}

// ─── Paciente ─────────────────────────────────────────────────────────────────
async function cargarEjercicios() {
  if (!S.ejercicios) S.ejercicios = await api("/api/ejercicios");
  return S.ejercicios;
}

// Una serie cancelada sin hacer ninguna repetición no cuenta como entrenamiento (igual que adherencia.py)
const entrenadas = (historial) => historial.filter((s) => s.repeticiones > 0);
const haceDias = (n) => isoLocal(new Date(Date.now() - n * 864e5));

function resumen(historial) {
  historial = entrenadas(historial);
  const dias = new Set(historial.map((s) => s.fecha.slice(0, 10)));
  const hace7 = haceDias(6), hace30 = haceDias(29);  // contando hoy
  const reps = historial.reduce((a, s) => a + s.repeticiones, 0);
  const errs = historial.reduce((a, s) => a + Math.min(s.errores, s.repeticiones), 0);
  return {
    series: historial.length,
    dias: dias.size,
    semana: historial.filter((s) => s.fecha.slice(0, 10) >= hace7).length,
    dias30: [...dias].filter((d) => d >= hace30).length,
    correcto: reps ? Math.round((100 * (reps - errs)) / reps) : null,
  };
}

/* Racha por semanas (lunes a domingo): una semana cuenta si entrenó los días que le pide su plan.
   Los días de descanso no la rompen, que para eso están en el plan. La semana en curso suma si ya está cumplida. */
const lunesDe = (fecha) => { const d = new Date(fecha + "T12:00"); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return isoLocal(d); };
const semanaAntes = (lunes, n = 1) => { const d = new Date(lunes + "T12:00"); d.setDate(d.getDate() - 7 * n); return isoLocal(d); };
const diasObjetivo = (plan) => (plan && plan.length ? Math.max(...plan.map((p) => p.dias_semana)) : 2);
function semanasCumplidas(historial, objetivo) {
  const dias = {};
  new Set(entrenadas(historial).map((s) => s.fecha.slice(0, 10))).forEach((d) => { const l = lunesDe(d); dias[l] = (dias[l] || 0) + 1; });
  return new Set(Object.keys(dias).filter((l) => dias[l] >= objetivo));
}
function calcularRacha(historial, objetivo) {
  const cumplidas = semanasCumplidas(historial, objetivo), esta = lunesDe(isoLocal(new Date()));
  let n = cumplidas.has(esta) ? 1 : 0;
  for (let l = semanaAntes(esta); cumplidas.has(l); l = semanaAntes(l)) n++;
  return n;
}
function mejorRacha(historial, objetivo) {
  let mejor = 0, actual = 0, previo = null;
  for (const l of [...semanasCumplidas(historial, objetivo)].sort()) {
    actual = previo && semanaAntes(l) === previo ? actual + 1 : 1;
    mejor = Math.max(mejor, actual); previo = l;
  }
  return mejor;
}
const diasEstaSemana = (historial) => {
  const lunes = lunesDe(isoLocal(new Date()));
  return new Set(entrenadas(historial).map((s) => s.fecha.slice(0, 10)).filter((d) => d >= lunes)).size;
};
function statRacha(historial, objetivo) {
  const racha = calcularRacha(historial, objetivo);
  return `<div class="stat"><span class="ic-caja ambar">${ic("llama", "peq")}</span><div>${racha
    ? `<b>${racha} ${racha === 1 ? "semana" : "semanas"}</b><span>${racha === 1 ? "cumplida" : "seguidas cumpliendo"}</span>`
    : `<b>${Math.min(diasEstaSemana(historial), objetivo)} de ${objetivo} días</b><span>para cumplir esta semana</span>`}</div></div>`;
}

/* Semana actual (lunes a domingo) con los días entrenados */
function semanaHtml(historial, objetivo) {
  const hechos = new Set(entrenadas(historial).map((s) => s.fecha.slice(0, 10)));
  const hoy = new Date(), lunes = new Date(hoy);
  lunes.setDate(hoy.getDate() - ((hoy.getDay() + 6) % 7));
  const hoyIso = isoLocal(hoy);
  let n = 0;
  const dias = DIAS_CORTOS.map((letra, i) => {
    const d = new Date(lunes); d.setDate(lunes.getDate() + i);
    const iso = isoLocal(d), hecho = hechos.has(iso);
    if (hecho) n++;
    return `<div class="dia-sem ${hecho ? "hecho" : ""} ${iso === hoyIso ? "hoy" : ""} ${iso > hoyIso ? "futuro" : ""}">
      <span>${letra}</span><i>${hecho ? ic("check", "mini") : d.getDate()}</i></div>`;
  }).join("");
  return `<div class="tarjeta semana-tira"><div class="semana-cab"><b>Esta semana</b><small>${n >= objetivo ? "¡Semana cumplida!" : `${n} de ${objetivo} días`}</small></div>
    <div class="dias-sem">${dias}</div></div>`;
}

/* Logros: medallas por constancia y volumen (se calculan del historial, no se guardan) */
function logros(historial, objetivo) {
  historial = entrenadas(historial);
  const series = historial.length, racha = mejorRacha(historial, objetivo);
  const perfectas = historial.filter((s) => !s.errores && s.repeticiones > 0).length;
  const lista = [
    ["llama", "Primer paso", "Tu primera serie", series >= 1],
    ["llama", "Semana cumplida", "Todos los días de tu plan", racha >= 1],
    ["llama", "Un mes constante", "4 semanas seguidas", racha >= 4],
    ["medalla", "Constancia", "8 semanas seguidas", racha >= 8],
    ["check-circulo", "Técnica perfecta", "Una serie sin errores", perfectas >= 1],
    ["diana", "10 series", "10 series hechas", series >= 10],
    ["diana", "50 series", "50 series hechas", series >= 50],
    ["medalla", "100 series", "100 series hechas", series >= 100],
  ];
  const conseguidos = lista.filter((l) => l[3]).length;
  return `<h3 class="seccion-tit">Logros <small>${conseguidos}/${lista.length}</small></h3>
    <div class="logros">${lista.map(([i, t, d, ok]) => `<div class="logro ${ok ? "ok" : ""}" title="${esc(d)}">
      <span class="medalla">${ic(i)}</span><b>${t}</b><small>${ok ? "Conseguido" : d}</small></div>`).join("")}</div>`;
}

function tabs(actual, opciones) {
  return `<nav class="tabs" style="--n:${opciones.length}">${opciones.map(([id, icono, texto]) =>
    `<button data-tab="${id}" ${id === actual ? 'aria-current="page"' : ""}>${ic(icono)}${texto}</button>`).join("")}</nav>`;
}

// ¿Le toca hoy este ejercicio? (ni lo ha terminado ya ni ha cumplido los días de esta semana)
const tocaHoy = (p) => !p.completado_hoy && !p.descanso_hoy;

async function pacienteInicio(tab) {
  S.guiada = null;
  // Antes de pintar, manda las series que quedaron en el móvil (si la red va lenta, no se espera más de 3 s)
  if (window.SerieMovil && SerieMovil.reenviar)
    await Promise.race([SerieMovil.reenviar(S.token, S.usuario.id), new Promise((ok) => setTimeout(ok, 3000))]);
  pintar(`<div class="cargando">Cargando…</div>`);
  let lista, historial, plan;
  try { [lista, historial, plan] = await Promise.all([cargarEjercicios(), api("/api/mi-historial"), api("/api/mi-plan")]); }
  catch (e) { return pintarError(e, () => pacienteInicio(tab)); }
  S.plan = plan.plan;
  aplicarAjustes(plan.ajustes);
  const mayor = !!(plan.ajustes && plan.ajustes.modo_mayor);

  const r = resumen(historial);
  const nota = plan.nota || null, sinLeer = notaSinLeer(nota);
  const cuenta = `<span class="acciones-cab">
    <button class="btn-icono buzon" id="buzon" aria-label="${sinLeer ? "Mensajes: 1 sin leer" : "Mensajes"}" title="Mensajes">${ic("mensaje")}${sinLeer ? `<span class="insignia" aria-hidden="true">1</span>` : ""}</button>
    <button class="btn-icono avatar" id="cuenta" aria-label="Mi cuenta" title="Mi cuenta">${esc((S.usuario.nombre || "?").slice(0, 1).toUpperCase())}</button></span>`;
  const pestañas = tabs(tab, [["hoy", "actividad", "Hoy"], ["progreso", "tendencia", "Mi progreso"]]);
  const objetivo = diasObjetivo(plan.plan);

  if (tab === "hoy") {
    const ultima = {};
    historial.forEach((s) => { ultima[s.ejercicio] ||= s.fecha; });
    const enPlan = new Set(plan.plan.map((p) => p.ejercicio));
    const pendientesLista = plan.plan.filter(tocaHoy);
    const pendientes = pendientesLista.length;
    const itemEjercicio = (e) => `
          <button class="item" data-ej="${esc(e.nombre)}">
            ${miniatura(e.nombre)}
            <span class="txt"><b>${esc(nombreVisible(e.nombre))}</b>
              <small>${pautaSerie(e)} · ${ultima[e.nombre] ? "último: " + fechaCorta(ultima[e.nombre]) : "sin hacer aún"}</small></span>
            <span class="flecha">${ic("flecha")}</span>
          </button>`;
    const itemPlan = (p) => {
      const pct = Math.min(100, Math.round((100 * p.hechas_hoy) / p.series));
      return `<button class="item ${p.completado_hoy ? "hecho" : ""}" data-ej="${esc(p.ejercicio)}">
        ${miniatura(p.ejercicio, p.completado_hoy)}
        <span class="txt"><b>${esc(nombreVisible(p.ejercicio))}</b>
          <small>${p.descanso_hoy ? "Hoy descansas" : `${Math.min(p.hechas_hoy, p.series)} de ${p.series} ${p.series === 1 ? "serie" : "series"} hoy`} · ${diasSemana(p.dias_semana)}</small>
          <span class="progreso" aria-hidden="true"><i style="width:${pct}%"></i></span></span>
        <span class="flecha">${ic("flecha")}</span></button>`;
    };
    const dolorHoy = historial.filter((s) => s.dolor >= DOLOR_ALTO && s.fecha.slice(0, 10) === isoLocal(new Date())).sort((x, y) => y.dolor - x.dolor)[0];
    const deHoy = plan.plan.filter((p) => !p.descanso_hoy), descansa = plan.plan.length && !deHoy.length;
    const seriesHoy = deHoy.reduce((a, p) => a + Math.min(p.hechas_hoy, p.series), 0);
    const seriesObjetivo = deHoy.reduce((a, p) => a + p.series, 0);
    const pctHoy = seriesObjetivo ? Math.round((100 * seriesHoy) / seriesObjetivo) : 0;
    // ~1 min por serie de 10 reps o 20-60 s, más el descanso
    const minutos = Math.max(1, Math.round(pendientesLista.reduce((a, p) => a + (p.series - Math.min(p.hechas_hoy, p.series)) * 1.5, 0)));

    const heroe = plan.plan.length ? `
        <section class="heroe">
          <div class="sup">
            <div><small>Sesión de hoy</small>
              <h3>${pendientes ? `${pendientes} ${pendientes === 1 ? "ejercicio pendiente" : "ejercicios pendientes"}` : descansa ? "Hoy toca descansar" : "¡Plan de hoy completado!"}</h3>
              <p>${pendientes ? `${seriesObjetivo - seriesHoy} series · unos ${minutos} min` : descansa ? "Ya has entrenado los días que te tocan esta semana." : "Buen trabajo. Tu fisioterapeuta ya puede ver tus series."}</p></div>
            ${descansa ? "" : `<div class="anillo" style="--p:${pctHoy}" role="img" aria-label="${pctHoy}% del plan de hoy"><b>${pctHoy}%</b></div>`}
          </div>
          ${pendientes ? `<button class="btn claro" id="empezar-hoy">${ic("play", "peq")} ${dolorHoy ? "Continuar de todas formas" : seriesHoy ? "Continuar sesión" : "Empezar sesión de hoy"}</button>`
        : `<div class="hecho">${ic("medalla")} ${descansa ? "Descansar también es parte del plan" : "Vuelve mañana para seguir con tu plan"}</div>`}
        </section>
        <div class="stats">
          <div class="stat"><span class="ic-caja">${ic("diana", "peq")}</span><div><b>${plan.adherencia == null ? "–" : plan.adherencia + "%"}</b><span>de tu plan en 7 días</span></div></div>
          ${statRacha(historial, objetivo)}
        </div>`
      : `<section class="heroe">
          <div class="sup"><div><small>Empieza cuando quieras</small><h3>Elige un ejercicio</h3>
            <p>Mira el vídeo, colócate delante de la cámara y la app te corrige en directo.</p></div></div>
        </section>
        <div class="stats">
          <div class="stat"><span class="ic-caja">${ic("actividad", "peq")}</span><div><b>${r.semana}</b><span>series esta semana</span></div></div>
          ${statRacha(historial, objetivo)}
        </div>`;

    const bloqueListas = plan.plan.length ? `
        <h3 class="seccion-tit">Tu plan de hoy <small>${descansa ? "Descanso" : `${seriesHoy}/${seriesObjetivo} series`}</small></h3>
        <div class="lista">${plan.plan.map(itemPlan).join("")}</div>
        ${mayor ? "" : `<h3 class="seccion-tit">Otros ejercicios</h3>`}
        ${mayor ? "" : `<div class="lista">${lista.filter((e) => !enPlan.has(e.nombre)).map(itemEjercicio).join("")}</div>`}`
      : `<h3 class="seccion-tit">Tus ejercicios</h3>
        <div class="lista">${lista.map(itemEjercicio).join("")}</div>`;

    pintar(`<main class="pantalla">${cabecera(null, { atras: false, derecha: cuenta })}
      <div class="contenido">
        <div class="saludo"><p class="fecha">${hoyLargo()}</p><h2>${saludoHora()}, ${esc(S.usuario.nombre)}</h2></div>
        ${dolorHoy ? `<div class="alerta parar" role="status">${ic("alerta")}<span><b>Hoy es mejor que pares.</b> Has marcado dolor ${dolorHoy.dolor}/10 en ${esc(nombreVisible(dolorHoy.ejercicio))}. ${TEXTO_DOLOR}</span></div>` : ""}
        ${heroe}
        ${mayor ? "" : semanaHtml(historial, objetivo)}
        ${bloqueListas}
      </div>${pestañas}</main>`, () => {
      app.querySelectorAll("[data-ej]").forEach((b) => (b.onclick = () => ir(() => detalleEjercicio(b.dataset.ej))));
      const empezar = document.getElementById("empezar-hoy");
      if (empezar) empezar.onclick = () => empezarSesionGuiada(pendientesLista);
    });
  } else {
    const hechos = lista.filter((e) => historial.some((s) => s.ejercicio === e.nombre));
    pintar(`<main class="pantalla">${cabecera("Mi progreso", { atras: false, derecha: cuenta })}
      <div class="contenido">
        <div class="kpis" style="margin-top:6px">
          <div class="kpi">${ic("actividad", "peq")}<b>${r.series}</b><span>series totales</span></div>
          <div class="kpi">${ic("calendario", "peq")}<b>${r.dias30}</b><span>días (últimos 30)</span></div>
          <div class="kpi">${ic("check-circulo", "peq")}<b>${r.correcto ?? "–"}${r.correcto != null ? "%" : ""}</b><span>ejecución correcta</span></div>
        </div>
        ${hechos.length ? bloqueProgreso(hechos.map((e) => e.nombre), historial)
        : vacioHtml("tendencia", "Cuando completes tu primera serie verás aquí tu evolución.")}
        ${logros(historial, objetivo)}
      </div>${pestañas}</main>`, () => activarProgreso());
  }
  document.getElementById("cuenta").onclick = hojaCuentaPaciente;
  document.getElementById("buzon").onclick = () => hojaMensajes(nota);
  // Al entrar en la app, el mensaje nuevo del fisio aparece unos segundos y luego queda en el buzón
  if (nota && (sinLeer || S.recienEntrado) && !S.mensajeMostrado) { S.mensajeMostrado = true; mensajeFlotante(nota, mayor); }
  app.querySelectorAll("[data-tab]").forEach((b) => (b.onclick = () => ir(() => pacienteInicio(b.dataset.tab), { reemplazar: true })));
}

/* ── Mensajes del fisioterapeuta ── */
const claveNota = () => "nota-leida:" + (S.usuario && S.usuario.nombre);
function notaSinLeer(nota) { return !!(nota && leer(claveNota()) !== nota.fecha); }
function marcarNotaLeida(nota) {
  if (!nota) return;
  guardar(claveNota(), nota.fecha);
  const b = document.getElementById("buzon");
  if (b) { b.querySelector(".insignia")?.remove(); b.setAttribute("aria-label", "Mensajes"); }
}
function mensajeFlotante(nota, mayor) {
  const el = document.getElementById("mensaje-flotante");
  el.innerHTML = `<button class="mf-cuerpo" aria-label="Abrir el mensaje de tu fisioterapeuta">
      <span class="ic-caja">${ic("mensaje", "peq")}</span>
      <span class="mf-txt"><small>Tu fisioterapeuta · ${fechaCorta(nota.fecha)}</small><b>${esc(nota.texto)}</b></span></button>
    <button class="mf-cerrar" aria-label="Cerrar">${ic("cerrar", "mini")}</button>
    <span class="mf-tiempo" aria-hidden="true"></span>`;
  const duracion = mayor ? 12000 : 7000;
  el.style.setProperty("--duracion", duracion + "ms");
  el.hidden = false;
  void el.offsetWidth;  // fuerza el estado inicial para que se vea la animación de entrada
  el.classList.add("visible");
  const cerrar = () => {
    clearTimeout(mensajeFlotante.t);
    el.classList.remove("visible");
    setTimeout(() => { el.hidden = true; el.innerHTML = ""; }, 300);
  };
  el.querySelector(".mf-cerrar").onclick = cerrar;
  el.querySelector(".mf-cuerpo").onclick = () => { cerrar(); hojaMensajes(nota); };
  clearTimeout(mensajeFlotante.t);
  mensajeFlotante.t = setTimeout(cerrar, duracion);
  if (mayor && leer("voz") !== false) hablar("Tienes un mensaje de tu fisioterapeuta: " + nota.texto);
}
function hojaMensajes(nota) {
  abrirHoja(`<h2>Mensajes</h2>
    ${nota ? `<div class="burbuja-msg"><span class="ic-caja">${ic("mensaje", "peq")}</span>
        <div><small>Tu fisioterapeuta · ${fechaCorta(nota.fecha)}</small><p>${esc(nota.texto)}</p></div></div>
      <p class="ayuda">Si tienes dudas sobre el mensaje o sientes dolor, coméntaselo en tu próxima consulta.</p>`
    : vacioHtml("mensaje", "Aún no tienes mensajes. Cuando tu fisioterapeuta te escriba, lo verás aquí y al abrir la app.")}
    <button class="btn fantasma" data-cerrar>Cerrar</button>`);
  marcarNotaLeida(nota);
}

/* Gráfica + lista por días de un ejercicio, con chips para cambiar de ejercicio. */
function bloqueProgreso(nombres, historial) {
  const html = `<h3 class="seccion-tit">Evolución por ejercicio</h3>
    <div class="chips" role="group" aria-label="Ejercicio">${nombres.map((n, i) =>
    `<button class="chip" data-chip="${esc(n)}" aria-pressed="${i === 0}">${esc(nombreVisible(n))}</button>`).join("")}</div>
    <div id="zona-progreso"></div>`;
  bloqueProgreso.ctx = { historial };
  return html;
}

/* Gráfica SVG: total diario (parte correcta y con error) y % de ejecución correcta.
   Se dibuja en el navegador para que siga el tema claro/oscuro y se vea nítida en cualquier pantalla. */
function graficaEvolucion(series, ej) {
  const porDia = {};
  series.forEach((s) => { const d = (porDia[s.fecha.slice(0, 10)] ||= [0, 0]); d[0] += s.repeticiones; d[1] += Math.min(s.errores, s.repeticiones); });
  const dias = Object.keys(porDia).sort().slice(-14);
  const W = 340, H = 190, iz = 30, de = 30, ar = 12, ab = 26;
  const ancho = W - iz - de, alto = H - ar - ab;
  const max = Math.max(1, ...dias.map((d) => porDia[d][0]));
  const paso = ancho / dias.length, barra = Math.min(22, paso * 0.62);
  const y = (v) => ar + alto - (alto * v) / max;
  const yp = (p) => ar + alto - (alto * p) / 100;
  const marcas = [0, Math.round(max / 2), max];
  let svg = marcas.map((m) => `<line class="eje" x1="${iz}" x2="${W - de}" y1="${y(m)}" y2="${y(m)}" ${m ? 'stroke-dasharray="3 4"' : ""}/>
    <text x="${iz - 6}" y="${y(m) + 3}" text-anchor="end">${m}</text>`).join("");
  svg += [0, 50, 100].map((p) => `<text x="${W - de + 6}" y="${yp(p) + 3}">${p}%</text>`).join("");
  const puntos = [];
  dias.forEach((d, i) => {
    const [tot, err] = porDia[d], ok = tot - err, cx = iz + paso * i + paso / 2;
    if (ok) svg += `<rect class="b-ok" x="${cx - barra / 2}" y="${y(tot)}" width="${barra}" height="${y(err) - y(tot)}" rx="3"/>`;
    if (err) svg += `<rect class="b-mal" x="${cx - barra / 2}" y="${y(err)}" width="${barra}" height="${ar + alto - y(err)}" rx="3"/>`;
    // Etiquetas contadas desde el último día: siempre sale el último y nunca se pisan dos
    if ((dias.length - 1 - i) % Math.ceil(dias.length / 6) === 0)
      svg += `<text x="${cx}" y="${H - 8}" text-anchor="middle">${+d.slice(8, 10)} ${MESES[+d.slice(5, 7) - 1]}</text>`;
    if (tot) puntos.push([cx, yp((100 * ok) / tot)]);  // un día sin repeticiones no es un 0 % de técnica
  });
  if (puntos.length > 1) svg += `<polyline class="linea" points="${puntos.map((p) => p.join(",")).join(" ")}"/>`;
  svg += puntos.map(([cx, cy]) => `<circle class="punto" cx="${cx}" cy="${cy}" r="3.2"/>`).join("");
  return `<div class="tarjeta grafica-svg">
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Evolución de ${esc(nombreVisible(ej))} en los últimos ${dias.length} días entrenados">${svg}</svg>
    <div class="leyenda"><span><i class="l-ok"></i>Correctas</span><span><i class="l-mal"></i>Con error</span><span><i class="l-pct"></i>% correcto</span>
      <span style="margin-left:auto">${esPorTiempo(ej) ? "segundos" : "repeticiones"} por día</span></div></div>`;
}

/* Recorrido de movimiento: el ángulo medio que guarda cada módulo (profundidad_media).
   En unos ejercicios mejora al bajar más (ángulo menor) y en otros al estirar más (ángulo mayor). */
const RECORRIDO = {
  Sentadilla: "menor", Zancadas: "menor", Bulgaras: "menor", "Peso Muerto": "menor",
  "Hip Thrust": "mayor", "Press Militar": "mayor", "Press Banca": "mayor",
};
function evolucionRecorrido(series, ej) {
  const sentido = RECORRIDO[ej];
  if (!sentido) return null;
  const porDia = {};
  series.filter((s) => s.profundidad_media > 0).forEach((s) => (porDia[s.fecha.slice(0, 10)] ||= []).push(s.profundidad_media));
  const dias = Object.keys(porDia).sort().map((d) => [d, porDia[d].reduce((a, b) => a + b, 0) / porDia[d].length]);
  if (dias.length < 2) return { sentido, dias, mejora: null };
  const k = Math.min(3, Math.floor(dias.length / 2));
  const media = (xs) => xs.reduce((a, [, v]) => a + v, 0) / xs.length;
  const antes = media(dias.slice(0, k)), ahora = media(dias.slice(-k));
  return { sentido, dias, antes, ahora, mejora: sentido === "menor" ? antes - ahora : ahora - antes };
}
function tarjetaRecorrido(series, ej) {
  const r = evolucionRecorrido(series, ej);
  if (!r || !r.dias.length) return "";
  const que = r.sentido === "menor" ? "Ángulo en lo más bajo del movimiento (más bajo = más recorrido)"
                                    : "Ángulo en la máxima extensión (más alto = más recorrido)";
  if (r.mejora === null)
    return `<div class="tarjeta tarjeta-rango"><h3>${ic("tendencia", "mini")} Recorrido de movimiento</h3>
      <p class="receta">${mayus(fechaCorta(r.dias[0][0]))}: ${Math.round(r.dias[0][1])}°. ${S.usuario?.rol === "fisio" ? "Cuando entrene otro día verás aquí cómo evoluciona." : "Entrena otro día y verás aquí cómo evoluciona."}</p></div>`;
  const g = Math.round(Math.abs(r.mejora));
  const [clase, texto] = g < 3 ? ["", "Estable"] : r.mejora > 0 ? ["ok", `+${g}° de recorrido`] : ["mal", `${g}° menos de recorrido`];
  const vs = r.dias.slice(-14).map(([, v]) => v), min = Math.min(...vs), max = Math.max(...vs), rango = Math.max(1, max - min);
  const W = 120, H = 34;
  const pts = vs.map((v, i) => {
    const x = vs.length === 1 ? W / 2 : (i * W) / (vs.length - 1);
    const t = (v - min) / rango;  // la línea sube cuando mejora
    return `${x.toFixed(1)},${(r.sentido === "menor" ? 3 + t * (H - 6) : H - 3 - t * (H - 6)).toFixed(1)}`;
  }).join(" ");
  return `<div class="tarjeta tarjeta-rango"><div class="rec-cab"><h3>${ic("tendencia", "mini")} Recorrido de movimiento</h3>
      <span class="etiqueta ${clase}">${texto}</span></div>
    <div class="rec-cuerpo"><div class="rec-cifras"><span><small>Al empezar</small><b>${Math.round(r.antes)}°</b></span>${ic("flecha", "mini")}
      <span><small>Ahora</small><b>${Math.round(r.ahora)}°</b></span></div>
      <svg viewBox="0 0 ${W} ${H}" class="rec-linea" aria-hidden="true"><polyline points="${pts}"/></svg></div>
    <p class="receta">${que}. Media de ${S.usuario?.rol === "fisio" ? "sus" : "tus"} primeros y últimos días entrenados.</p></div>`;
}

function activarProgreso() {
  const chips = app.querySelectorAll("[data-chip]");
  if (!chips.length) return;
  const mostrar = (ej) => {
    chips.forEach((c) => c.setAttribute("aria-pressed", c.dataset.chip === ej));
    const { historial } = bloqueProgreso.ctx;
    const series = historial.filter((s) => s.ejercicio === ej);
    const porDia = {};
    series.forEach((s) => (porDia[s.fecha.slice(0, 10)] ||= []).unshift(s));
    const unidad = (n) => esPorTiempo(ej) ? "s" : (n === 1 ? " rep" : " reps");
    document.getElementById("zona-progreso").innerHTML = `
      ${tarjetaRecorrido(series, ej)}
      ${graficaEvolucion(series, ej)}
      <h3 class="seccion-tit">Historial</h3>
      <div class="lista">${Object.keys(porDia).sort().reverse().slice(0, 30).map((d) => `
        <div class="tarjeta dia"><h3>${mayus(fechaCorta(d))} <span class="etiqueta">${porDia[d].length} ${porDia[d].length === 1 ? "serie" : "series"}</span></h3>
          ${porDia[d].map((s, i) => `<div class="serie"><span>Serie ${i + 1} · ${esc(s.nivel)}</span>
            <span class="etiqueta ${claseErrores(s)}">${s.repeticiones}${unidad(s.repeticiones)} · ${s.errores} ${s.errores === 1 ? "error" : "errores"}</span></div>`).join("")}
        </div>`).join("")}</div>`;
  };
  chips.forEach((c) => (c.onclick = () => mostrar(c.dataset.chip)));
  mostrar(chips[0].dataset.chip);
}

/* Cómo colocar el móvil: la escena vista de lado y cómo tiene que salir en la pantalla. Sale de los consejos del ejercicio. */
const TUMBADO = ["Press Banca", "Plancha", "Hip Thrust"];
const FIGURAS = {  // en un cuadro de 100 x 100 con el suelo en y = 96
  frente: `<circle cx="50" cy="14" r="8"/><path d="M50 26V56M50 30L34 44L30 60M50 30L66 44L70 60M50 56L41 76L40 94M50 56L59 76L60 94"/>`,
  perfil: `<circle cx="51" cy="14" r="8"/><path d="M48 26V56M48 30L53 45L60 57M48 56L52 76L48 94H57"/>`,
  Plancha: `<circle cx="16" cy="66" r="7"/><path d="M28 72L90 88M28 72V93H16M90 88V94"/>`,
  "Press Banca": `<circle cx="13" cy="86" r="7"/><path d="M25 88H60L74 68L82 93H90M30 88L34 72L30 58"/>`,
  "Hip Thrust": `<circle cx="13" cy="62" r="7"/><path d="M24 67L58 67L80 67L80 93H90"/><path class="apoyo" d="M18 78H36V94H18Z"/>`,
};
function dibujoCamara(ej) {
  const texto = ej.consejos.join(" "), frente = /DE FRENTE/.test(texto), suelo = TUMBADO.includes(ej.nombre);
  const metros = ((texto.match(/al menos ([\d.,]+) ?m/) || [])[1] || "2").replace(".", ",");
  const altura = suelo ? ["cerca del suelo", 84] : /altura de tu pecho/.test(texto) ? ["a la altura del pecho", 44] : /cintura/.test(texto) ? ["a la altura de la cintura", 56] : ["a la altura de la cadera", 60];
  const figura = FIGURAS[suelo ? ej.nombre : frente ? "frente" : "perfil"], y = altura[1];
  const desc = `Móvil ${altura[0]}, a ${metros} metros o más. ${frente ? "Ponte de frente a la cámara" : "Ponte de lado a la cámara"} y que se te vea entero.`;
  // En la escena se ve al paciente desde un lado: si está de frente al móvil, aquí sale de perfil, y al revés
  const enEscena = suelo ? figura : FIGURAS[frente ? "perfil" : "frente"];
  return `<figure class="dibujo-camara" role="img" aria-label="${esc(desc)}">
    <div class="paneles"><svg viewBox="0 0 220 128" aria-hidden="true">
      <path class="cono" d="M24 ${y}L212 2V98H24Z"/><path class="suelo" d="M6 98H214"/>
      <rect class="movil" x="15" y="${y - 12}" width="9" height="24" rx="2.5"/><path class="apoyo" d="M19 ${y + 12}V98"/>
      <g class="cuerpo" transform="translate(${frente && !suelo ? "218 0) scale(-1 1" : "112 0"})">${enEscena}</g>
      <path class="cota" d="M24 110H162M24 106V114M162 106V114"/><text x="93" y="124">${metros} m o más</text></svg>
    <svg viewBox="0 0 76 128" aria-hidden="true"><rect class="pantalla-movil" x="5" y="3" width="66" height="122" rx="9"/>
      <g class="cuerpo" transform="translate(11 ${suelo ? 34 : 24}) scale(.54 ${suelo ? ".54" : ".84"})">${figura}</g>
      <circle class="bien" cx="38" cy="112" r="7"/><path class="bien-v" d="M34.5 112L37 114.5L41.5 109.5"/></svg></div>
    <figcaption><b>${frente ? "De frente" : "De lado"}</b> y el móvil ${altura[0]}. Tienes que salir entero.</figcaption></figure>`;
}

const sinEmoji = (t) => t.replace(/^[^\p{L}\d]+/u, "");  // los consejos traen un emoji delante (app de escritorio)

async function detalleEjercicio(nombre, mensajeError) {
  if (window.AnalisisNavegador) AnalisisNavegador.adelantar();  // mientras ve el vídeo se va descargando el análisis
  const ej = (await cargarEjercicios()).find((e) => e.nombre === nombre);
  const recetado = (S.plan || []).find((p) => p.ejercicio === nombre);
  // Si el fisio lo ha recetado, se empieza en su nivel; si no, en el último que eligió el paciente
  let nivel = (recetado && recetado.nivel) || leer("nivel:" + nombre) || "principiante";
  pintar(`<main class="pantalla">${cabecera(nombreVisible(nombre))}
    <div class="contenido sin-tabs">
      ${mensajeError ? `<div class="alerta">${ic("alerta")}<span>${esc(mensajeError)}</span></div>` : ""}
      ${recetado ? `<div class="tarjeta receta-fisio"><span class="ic-caja">${ic("plan", "peq")}</span><div><b>Pautado por tu fisioterapeuta</b>
        <p class="receta" style="margin-top:2px">${recetado.series} ${recetado.series === 1 ? "serie" : "series"} al día · ${diasSemana(recetado.dias_semana)}.
        ${recetado.descanso_hoy ? "Esta semana ya lo has hecho los días que tocaban: hoy puedes descansar." : `Hoy llevas ${Math.min(recetado.hechas_hoy, recetado.series)} de ${recetado.series}.`}</p></div></div>` : ""}
      <div class="marco-video">
        ${videoConVoz(ej)}
        <span class="marca-agua">${ic("play-circulo", "mini")} Cómo se hace</span>
      </div>
      <div class="pauta">
        <span>${ic(ej.por_tiempo ? "reloj" : "repeticiones", "mini")} ${pautaSerie(ej, recetado && recetado.nivel)}</span>
        <span>${ic("camara", "mini")} Te corrige en directo</span>
        <span>${ic("alerta", "mini")} Para tras 3 errores</span>
      </div>
      <h3 class="seccion-tit">Antes de empezar</h3>
      ${dibujoCamara(ej)}
      <ul class="consejos">${ej.consejos.map((c) => `<li>${esc(sinEmoji(c))}</li>`).join("")}</ul>
      <h3 class="seccion-tit">Nivel</h3>
      <div class="segmentado" role="group" aria-label="Nivel">${NIVELES.map(([id, txt]) =>
    `<button data-nivel="${id}" aria-pressed="${id === nivel}">${txt}</button>`).join("")}</div>
      <div class="pie-fijo"><button class="btn" id="empezar">${ic("play", "peq")} Empezar serie</button></div>
    </div></main>`, () => {
    activarVoz(app, leer("voz-videos") !== false);
    app.querySelectorAll("[data-nivel]").forEach((b) => (b.onclick = () => {
      nivel = b.dataset.nivel; guardar("nivel:" + nombre, nivel);
      app.querySelectorAll("[data-nivel]").forEach((x) => x.setAttribute("aria-pressed", x === b));
    }));
    document.getElementById("empezar").onclick = () => elegirFuente(ej, nivel);
  });
}

// En estos ejercicios el vídeo explicativo no está grabado como pide el análisis (encuadre, cortes o tiempo)
// y la prueba sale mal aunque la técnica sea buena: no se ofrece.
const SIN_EJEMPLO = ["Sentadilla", "Press Banca", "Propiocepcion", "Bulgaras"];

function elegirFuente(ej, nivel, { guiada = false } = {}) {
  const conEjemplo = window.DEMO || (!guiada && !SIN_EJEMPLO.includes(ej.nombre));
  const hayCamara = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  abrirHoja(`<h2>${guiada ? "¿Cómo quieres hacer la sesión?" : "¿Cómo quieres hacer la serie?"}</h2>
    <div class="lista">
      ${hayCamara ? `
      <button class="item" data-fuente="user"><span class="emoji">${ic("selfie")}</span><span class="txt"><b>Cámara frontal</b><small>Apoya el móvil y ponte delante</small></span><span class="flecha">${ic("flecha")}</span></button>
      <button class="item" data-fuente="environment"><span class="emoji">${ic("camara")}</span><span class="txt"><b>Cámara trasera</b><small>Si otra persona te graba</small></span><span class="flecha">${ic("flecha")}</span></button>`
      : `<div class="alerta">Para usar la cámara abre la app con <b>https</b> o desde este mismo ordenador (localhost).</div>`}
      ${guiada ? "" : `<button class="item" data-fuente="archivo"><span class="emoji">${ic("subir")}</span><span class="txt"><b>Analizar un vídeo</b><small>Un vídeo grabado de tu ejercicio</small></span><span class="flecha">${ic("flecha")}</span></button>`}
      ${conEjemplo ? `<button class="item" data-fuente="ejemplo"><span class="emoji">${ic("play-circulo")}</span><span class="txt"><b>Probar con el vídeo de ejemplo</b><small>${window.DEMO ? "Demostración: analiza el vídeo explicativo" : "Para ver cómo funciona. No se guarda"}</small></span><span class="flecha">${ic("flecha")}</span></button>` : ""}
    </div>
    <input type="file" id="archivo" accept="video/*" hidden>
    <button class="btn fantasma" data-cerrar style="margin-top:8px">Cancelar</button>`, (hoja) => {
    const input = hoja.querySelector("#archivo");
    input.onchange = () => input.files[0] && ir(() => serieDirecto(ej, nivel, { tipo: "video", url: URL.createObjectURL(input.files[0]) }));
    hoja.querySelectorAll("[data-fuente]").forEach((b) => (b.onclick = () => {
      const f = b.dataset.fuente;
      if (guiada) { S.guiada.fuente = f; return ir(() => pasoGuiado()); }
      if (f === "archivo") return input.click();
      if (f === "ejemplo") return ir(() => serieDirecto(ej, nivel, { tipo: "video", url: ej.video_analisis || ej.video, ejemplo: true }));
      ir(() => serieDirecto(ej, nivel, { tipo: "camara", modo: f }));
    }));
  });
}

// ─── Sesión guiada: encadena todas las series pendientes de hoy ───────────────
const ejDe = (nombre) => S.ejercicios.find((e) => e.nombre === nombre);
function empezarSesionGuiada(pendientes) {
  const cola = [];
  pendientes.forEach((p) => {
    for (let i = Math.min(p.hechas_hoy, p.series); i < p.series; i++) cola.push({ ejercicio: p.ejercicio, nivel: p.nivel, serie: i + 1, de: p.series });
  });
  if (!cola.length) return;
  if (window.AnalisisNavegador) AnalisisNavegador.adelantar();
  S.guiada = { cola, i: 0, fuente: null, inicio: Date.now(), hechas: 0 };
  elegirFuente(ejDe(cola[0].ejercicio), cola[0].nivel, { guiada: true });
}
function fuenteGuiada(ej) {
  const f = S.guiada.fuente;
  return f === "ejemplo" ? { tipo: "video", url: ej.video_analisis || ej.video, ejemplo: true } : { tipo: "camara", modo: f };
}
// Lo que hay que hacer en una serie: 10 repeticiones, o los segundos del nivel en plancha y propiocepción
const segundosNivel = (ej, nivel) => (ej.segundos && ej.segundos[nivel]) || null;
/* Vídeo explicativo con la voz que lo narra. Los móviles solo dejan arrancar solo un vídeo si va en silencio,
   así que se intenta con voz (si el paciente no la quitó) y, si el navegador no deja, sale el botón «Activar voz». */
function videoConVoz(ej) {
  return `<video class="video-explicativo" src="${ej.video}${ej.video.includes("?") ? "&" : "?"}v=alvaro" ${ej.portada ? `poster="${ej.portada}"` : ""} controls playsinline muted loop autoplay preload="auto"></video>
    <button type="button" class="btn-voz" data-voz></button>`;
}
function activarVoz(raiz, conVoz) {
  raiz.querySelectorAll("[data-voz]").forEach((b) => {
    const v = b.parentElement.querySelector("video");
    const pintarBoton = () => {
      b.setAttribute("aria-pressed", String(!v.muted));
      b.innerHTML = v.muted ? `${ic("silencio", "mini")}<span>Activar voz</span>` : `${ic("voz", "mini")}<span>Voz</span>`;
      b.classList.toggle("activa", !v.muted);
    };
    b.onclick = () => {
      const activar = v.muted;
      v.muted = !activar;
      guardar("voz-videos", activar);
      if (activar) { v.currentTime = 0; v.play().catch(() => { }); }
      pintarBoton();
    };
    v.addEventListener("volumechange", pintarBoton);
    pintarBoton();
    if (conVoz) {
      v.muted = false;
      v.play().then(pintarBoton).catch(() => { v.muted = true; v.play().catch(() => { }); pintarBoton(); });
    }
  });
}

function pautaSerie(ej, nivel) {
  if (!ej.por_tiempo) return "10 repeticiones";
  if (segundosNivel(ej, nivel)) return `${segundosNivel(ej, nivel)} segundos`;
  const v = Object.values(ej.segundos || {});
  return v.length ? `${Math.min(...v)}–${Math.max(...v)} segundos según el nivel` : "30 segundos";
}
const barraSesion = () => S.guiada
  ? `<div class="progreso-sesion" aria-label="Serie ${S.guiada.i + 1} de ${S.guiada.cola.length}"><i style="width:${Math.round(100 * S.guiada.i / S.guiada.cola.length)}%"></i></div>` : "";
function salirGuiada() { S.guiada = null; inicio(() => pacienteInicio("hoy")); }

/* Pantalla entre series: descanso con cuenta atrás y lo que viene después */
function pasoGuiado({ descanso = 0 } = {}) {
  const g = S.guiada, paso = g.cola[g.i], ej = ejDe(paso.ejercicio);
  let quedan = descanso;
  const mmss = (t) => `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
  pintar(`<main class="pantalla guiada">
    <header class="cabecera"><button class="btn-icono" id="g-salir" aria-label="Salir de la sesión">${ic("cerrar")}</button>
      <h1>Sesión de hoy</h1><span class="etiqueta">${g.i + 1}/${g.cola.length}</span></header>
    ${barraSesion()}
    <div class="contenido sin-tabs">
      ${descanso ? `<div class="descanso"><small>Descanso</small><b id="g-reloj">${mmss(quedan)}</b>
        <span class="progreso"><i id="g-barra" style="width:100%"></i></span></div>` : ""}
      <p class="g-sig">${descanso ? "A continuación" : "Primera serie"}</p>
      <div class="g-tarjeta">
        ${ej.portada ? `<img src="${ej.portada}" alt="">` : ""}
        <div><h2>${esc(nombreVisible(ej.nombre))}</h2><p>Serie ${paso.serie} de ${paso.de} · ${esc(paso.nivel)} · ${pautaSerie(ej, paso.nivel)}</p></div>
      </div>
      ${dibujoCamara(ej)}
      <div class="pie-fijo"><button class="btn" id="g-empezar">${ic("play", "peq")} ${descanso ? "Saltar descanso" : "Empezar"}</button>
        <button class="btn fantasma" id="g-ver">Ver cómo se hace</button></div>
    </div></main>`, () => {
    const lanzar = () => { clearInterval(t); ir(() => serieDirecto(ej, paso.nivel, fuenteGuiada(ej)), { reemplazar: true }); };
    const t = descanso ? setInterval(() => {
      const reloj = document.getElementById("g-reloj");
      if (!reloj) return clearInterval(t);
      quedan--;
      reloj.textContent = mmss(Math.max(0, quedan));
      document.getElementById("g-barra").style.width = `${100 * Math.max(0, quedan) / descanso}%`;
      if (quedan === 3) hablar(`Siguiente: ${nombreVisible(ej.nombre)}`);
      if (quedan <= 0) lanzar();
    }, 1000) : null;
    document.getElementById("g-empezar").onclick = lanzar;
    document.getElementById("g-salir").onclick = () => { clearInterval(t); salirGuiada(); };
    document.getElementById("g-ver").onclick = () => { clearInterval(t); abrirHoja(`<h2>${esc(nombreVisible(ej.nombre))}</h2>
      <div class="marco-video en-hoja">${videoConVoz(ej)}</div>
      <button class="btn secundario" data-cerrar>Cerrar</button>`, (hoja) => activarVoz(hoja, leer("voz-videos") !== false)); };
  });
}

/* Final de la sesión guiada: resumen y celebración discreta */
async function sesionCompletada() {
  const g = S.guiada; S.guiada = null;
  const minutos = Math.max(1, Math.round((Date.now() - g.inicio) / 6e4));
  const objetivo = diasObjetivo(S.plan);
  let dias = 0;
  try { dias = diasEstaSemana(await api("/api/mi-historial")); } catch (_) { }
  hablar("¡Sesión completada! Buen trabajo.");
  pintar(`<main class="pantalla resultado celebracion">
    <div class="confeti" aria-hidden="true">${Array.from({ length: 18 }, (_, i) => `<i style="--i:${i}"></i>`).join("")}</div>
    <div class="grande">${ic("medalla")}</div><h2>¡Sesión completada!</h2>
    <p>Has hecho todo lo de hoy. Tu fisioterapeuta ya puede ver tus series.</p>
    <div class="resumen-serie">
      <div><b>${g.hechas}</b><span>series</span></div>
      <div><b>${minutos}</b><span>minutos</span></div>
      <div><b>${dias}/${objetivo}</b><span>días esta semana</span></div>
    </div>
    <div class="fila-btns"><button class="btn" id="b2">Volver al inicio</button></div></main>`, () => {
    document.getElementById("b2").onclick = () => inicio(() => pacienteInicio("hoy"));
  });
}

// ─── Serie en directo ─────────────────────────────────────────────────────────
let limpiezaDirecto = null;

async function serieDirecto(ej, nivel, fuente) {
  pintar(`<div class="directo">
    <div class="barra-sup">
      <button class="btn-icono" id="cerrar" aria-label="Detener y salir">${ic("cerrar")}</button>
      <h2>${esc(nombreVisible(ej.nombre))} · ${esc(nivel)}</h2>
      <button class="btn-icono" id="voz" aria-label="Voz" aria-pressed="${leer("voz") !== false}" title="Correcciones por voz">${ic("voz")}</button>
      <span class="fallos" id="errores" role="img" aria-label="0 de 3 errores permitidos" title="Errores (a los 3 se para la serie)"><i></i><i></i><i></i></span>
    </div>
    ${barraSesion()}
    <div class="lienzo">
      <video id="entrada" class="oculto" playsinline muted></video>
      <img id="salida" alt="Vista de la cámara con el análisis de tu postura">
      <div class="cuenta-grande" id="cuenta" hidden></div>
      <div class="colocacion" id="colocacion" hidden aria-live="polite"></div>
      <div class="marcador" id="contador" hidden aria-live="polite">
        <svg viewBox="0 0 100 100" aria-hidden="true"><circle class="pista" cx="50" cy="50" r="44"/><circle class="arco" id="arco" cx="50" cy="50" r="44" pathLength="100"/></svg>
        <div class="cifra"><b id="hechas">0</b><span id="objetivo">/${ej.por_tiempo ? segundosNivel(ej, nivel) || 30 : 10}</span></div>
        <small>${ej.por_tiempo ? "segundos" : "repeticiones"}</small>
      </div>
      ${ej.por_tiempo ? "" : `<div class="recorrido" id="recorrido" hidden aria-hidden="true"><span>Recorrido</span><div class="tubo"><i id="recorrido-nivel"></i></div></div>`}
      <div class="consejo" id="consejo" hidden></div>
      <div class="mensaje" id="mensaje">Preparando la cámara…</div>
    </div>
    <div class="barra-inf">
      <button class="btn peligro" id="detener">${ic("parar", "peq")} Terminar serie</button>
    </div></div>`);

  const video = document.getElementById("entrada");
  const salida = document.getElementById("salida");
  const mensaje = document.getElementById("mensaje");
  const pildora = document.getElementById("errores");
  const cuentaEl = document.getElementById("cuenta"), contadorEl = document.getElementById("contador"), consejoEl = document.getElementById("consejo");
  const botonVoz = document.getElementById("voz");
  let consejoPrevio = "", encuadrePrevio = "", ultimaVoz = 0, inicioSerie = null, cuentaPrevia = 0, hechasPrevias = 0, erroresPrevios = 0;
  const recorridoEl = document.getElementById("recorrido"), nivelEl = document.getElementById("recorrido-nivel");
  const hechasEl = document.getElementById("hechas"), objetivoEl = document.getElementById("objetivo"), arcoEl = document.getElementById("arco");
  botonVoz.onclick = () => {
    const on = botonVoz.getAttribute("aria-pressed") !== "true";
    botonVoz.setAttribute("aria-pressed", on); guardar("voz", on);
    if (!on) try { speechSynthesis.cancel(); } catch (_) { }
  };
  const lienzo = document.createElement("canvas");
  const ctx = lienzo.getContext("2d");
  // Hasta 2 fotogramas en vuelo: el móvil prepara el siguiente mientras el servidor analiza el anterior
  const MAX_EN_VUELO = 2;
  let ultimo = {};  // último marcador recibido
  let stream = null, ws = null, enVuelo = 0, terminado = false, urlPrevia = null, vivo = true;

  const limpiar = () => {
    vivo = false;
    stream && stream.getTracks().forEach((t) => t.stop());
    video.pause();
    if (ws && ws.readyState === 1 && !terminado) ws.send("stop");
    urlPrevia && URL.revokeObjectURL(urlPrevia);
    limpiezaDirecto = null;
  };
  limpiezaDirecto = limpiar;

  const terminar = () => {
    if (terminado) return;
    terminado = true;
    mensaje.textContent = "Guardando la serie…";
    if (ws && ws.readyState === 1) ws.send("stop");
  };
  document.getElementById("detener").onclick = terminar;
  document.getElementById("cerrar").onclick = terminar;

  try {
    if (fuente.tipo === "camara") {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false, video: { facingMode: fuente.modo, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      video.srcObject = stream;
    } else {
      video.src = fuente.url;
      video.onended = terminar;
    }
    await video.play();
  } catch (e) {
    limpiar();
    mensaje.textContent = fuente.tipo === "camara"
      ? "No se ha podido abrir la cámara. Revisa que la app tenga permiso para usarla."
      : "No se ha podido reproducir el vídeo.";
    document.getElementById("detener").textContent = "Volver";
    document.getElementById("detener").onclick = volver;
    document.getElementById("cerrar").onclick = volver;
    return;
  }
  if (!vivo) return;

  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  const urlSerie = `${proto}//${location.host}/ws/serie?${window.DEMO ? `token=${encodeURIComponent(S.token)}&` : ""}ejercicio=${encodeURIComponent(ej.nombre)}&nivel=${nivel}${fuente.ejemplo ? "&ejemplo=1" : ""}`;
  // Con servidor, la serie se analiza en el propio móvil (serie_movil.js): la imagen no sale del teléfono.
  // Si el móvil no puede, SerieMovil pasa sola al análisis en el servidor.
  const ajustes = S.ajustes || {};
  ws = window.SerieMovil && ajustes.analisis_en_movil !== false
    ? new window.SerieMovil(urlSerie, S.token, { compartirVideo: ajustes.compartir_video === true && !fuente.ejemplo, ejemplo: !!fuente.ejemplo, usuario: S.usuario.id })
    : new WebSocket(urlSerie);
  ws.binaryType = "arraybuffer";

  const enviar = () => {
    if (!vivo || terminado || enVuelo >= MAX_EN_VUELO || !ws || ws.readyState !== 1) return;
    if (!video.videoWidth) { setTimeout(enviar, 100); return; }  // la cámara aún no da imagen
    // 720 px de ancho (como una webcam HD): el marcador que dibuja cada módulo cabe también en vertical
    const escala = Math.min(1, 720 / video.videoWidth);
    lienzo.width = Math.round(video.videoWidth * escala);
    lienzo.height = Math.round(video.videoHeight * escala);
    ctx.drawImage(video, 0, 0, lienzo.width, lienzo.height);
    // toDataURL es síncrono (~20 ms); toBlob puede retrasarse mucho si el navegador está en segundo plano
    const datos = lienzo.toDataURL("image/jpeg", 0.72);
    const bin = atob(datos.slice(datos.indexOf(",") + 1));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    ws.send(bytes);
    enVuelo++;
    queueMicrotask(enviar);
  };

  // Marcador grande encima del vídeo: cuenta atrás, repeticiones y la corrección del motor (texto y voz)
  function pintarMarcador(d) {
    const prep = d.preparacion || 0;
    // Asistente de colocación: hasta que se te ve entero (y bien orientado) no empieza la cuenta atrás
    const colocando = !!prep && d.colocado === false;
    const colocacionEl = document.getElementById("colocacion");
    colocacionEl.hidden = !colocando;
    if (colocando) colocacionEl.innerHTML = `<b>Colócate</b>${(d.colocacion || []).map((c) =>
      `<span class="${c.ok ? "ok" : ""}">${ic(c.ok ? "check-circulo" : "alerta", "mini")}${esc(c.texto)}</span>`).join("")}
      <small>La cuenta atrás empieza sola cuando estés bien colocado</small>`;
    cuentaEl.hidden = !prep || colocando;
    if (prep && !colocando) {
      cuentaEl.textContent = prep;
      if (prep !== cuentaPrevia && prep <= 3 && botonVoz.getAttribute("aria-pressed") === "true") hablar(String(prep));
    }
    cuentaPrevia = prep;
    if (!prep && (d.hechas != null || d.contador != null)) {
      contadorEl.hidden = false;
      // Servidor antiguo (sin «hechas»): se enseña su contador tal cual
      const hechas = d.hechas ?? (parseInt(d.contador, 10) || 0), objetivo = d.objetivo || (ej.por_tiempo ? segundosNivel(ej, nivel) || 30 : 10);
      hechasEl.textContent = hechas;
      objetivoEl.textContent = `/${objetivo}`;
      // Anillo: series de repeticiones → repeticiones hechas; por tiempo → tiempo transcurrido
      const pct = d.por_tiempo ? (d.progreso ?? 0) : Math.min(100, (100 * hechas) / objetivo);
      arcoEl.style.strokeDashoffset = 100 - pct;
      if (!d.por_tiempo && hechas > hechasPrevias) {
        // Repetición nueva: salto del marcador, verde si ha salido bien y rojo si ha sumado un error
        const mal = d.errores > erroresPrevios;
        contadorEl.classList.remove("rep-ok", "rep-mal"); void contadorEl.offsetWidth;
        contadorEl.classList.add(mal ? "rep-mal" : "rep-ok");
        try { navigator.vibrate && navigator.vibrate(mal ? [60, 60, 60] : 40); } catch (_) { }
        // Modo persona mayor: cuenta en voz alta (sin pisar una corrección que se acaba de decir)
        if (document.body.classList.contains("modo-mayor") && botonVoz.getAttribute("aria-pressed") === "true" && Date.now() - ultimaVoz > 1200)
          hablar(String(hechas));
      }
      hechasPrevias = hechas; erroresPrevios = d.errores;
      if (recorridoEl && d.progreso != null) {
        recorridoEl.hidden = false;
        nivelEl.style.height = `${d.progreso}%`;
        recorridoEl.classList.toggle("llega", d.progreso >= 100);
      }
    }
    if (recorridoEl) recorridoEl.classList.toggle("apagado", !d.persona_detectada);
    const consejo = (d.consejo || "").trim();
    consejoEl.hidden = !consejo || !!prep;
    consejoEl.textContent = consejo;
    consejoEl.className = "consejo " + (d.estado_esqueleto || "neutro");
    if (consejo && consejo !== consejoPrevio && !prep && botonVoz.getAttribute("aria-pressed") === "true" && Date.now() - ultimaVoz > 1800) {
      hablar(consejo.replace(/[¡!]/g, "")); ultimaVoz = Date.now();
    }
    if (consejo) consejoPrevio = consejo;
  }

  ws.onopen = () => { mensaje.textContent = ""; inicioSerie = Date.now(); enviar(); };
  ws.onerror = () => { mensaje.textContent = "Se ha perdido la conexión con el servidor."; };
  ws.onmessage = (ev) => {
    if (!vivo) return;
    if (typeof ev.data !== "string") {
      const url = URL.createObjectURL(new Blob([ev.data], { type: "image/jpeg" }));
      salida.src = url; urlPrevia && URL.revokeObjectURL(urlPrevia); urlPrevia = url;
      return;
    }
    const d = JSON.parse(ev.data);
    if (d.estado === "guardado") {
      limpiar();
      const duracion = inicioSerie ? Math.round((Date.now() - inicioSerie) / 1000) : null;
      return ir(() => resultadoSerie(ej, nivel, d.resultado, {
        duracion, ejemplo: !!fuente.ejemplo && !window.DEMO, fecha: d.fecha, pendiente: d.pendiente,
        repeticiones: d.repeticiones ?? ultimo.hechas, errores: d.errores ?? ultimo.errores,
      }), { reemplazar: true });
    }
    if (d.estado === "error") {
      terminado = true; limpiar(); mensaje.textContent = d.mensaje;
      const b = document.getElementById("detener");
      b.textContent = "Volver"; b.onclick = volver; document.getElementById("cerrar").onclick = volver;
      return;
    }
    ultimo = d;
    pildora.querySelectorAll("i").forEach((p, i) => p.classList.toggle("on", i < d.errores));
    pildora.setAttribute("aria-label", `${d.errores} de 3 errores permitidos`);
    pintarMarcador(d);
    if (d.estado === "completado" || d.estado === "cortafuegos") {
      terminado = true; mensaje.textContent = "Guardando la serie…"; return;
    }
    if (!terminado) mensaje.textContent = d.encuadre || (d.persona_detectada || d.preparacion ? "" : "No te veo bien. Colócate como indican los consejos.");
    // Sin las articulaciones del ejercicio en la imagen no se cuenta nada: se avisa también de viva voz
    if (d.encuadre && d.encuadre !== encuadrePrevio && botonVoz.getAttribute("aria-pressed") === "true" && Date.now() - ultimaVoz > 1800) {
      hablar(d.encuadre); ultimaVoz = Date.now();
    }
    encuadrePrevio = d.encuadre || "";
    enVuelo = Math.max(0, enVuelo - 1);
    queueMicrotask(enviar);
  };
}

const CARAS_DOLOR = [[0, "😀", "Sin dolor"], [1, "🙂", "Leve"], [4, "😐", "Moderado"], [7, "😣", "Fuerte"], [9, "😫", "Muy fuerte"]];
const caraDolor = (n) => CARAS_DOLOR.filter((c) => n >= c[0]).pop();
function cuandoFue(fecha) {
  const dias = Math.round((new Date(isoLocal(new Date())) - new Date(fecha.slice(0, 10))) / 864e5);
  if (dias <= 0) return "en la serie anterior";
  if (dias === 1) return "ayer";
  if (dias < 7) return "el " + DIAS[new Date(fecha.slice(0, 10) + "T12:00").getDay()];
  return "el " + fechaCorta(fecha, false).replace(/ \d{4}$/, "");
}

const DOLOR_ALTO = 7;  // como en adherencia.py: desde aquí se avisa al fisio y se propone parar
const TEXTO_DOLOR = "Descansa y habla con tu fisioterapeuta antes de seguir. Si es muy fuerte o no se te pasa, consulta a un médico.";
function resultadoSerie(ej, nivel, resultado, { duracion = null, ejemplo = false, fecha = null, pendiente = null, repeticiones = null, errores = null } = {}) {
  const textos = {
    completado: ["check-circulo", "", "¡Serie completada!", `Muy bien hecho. Tu fisioterapeuta ya puede ver los resultados de la serie.`],
    cortafuegos: ["alerta", "ambar", "Paramos para cuidarte", "Vuelve a ver el vídeo explicativo para mejorar la técnica en el ejercicio."],
    detenido: ["guardar", "azul", "Serie guardada", "Has terminado la serie antes de tiempo. La hemos guardado igualmente."],
  };
  let [icono, tono, titulo, texto] = textos[resultado] || textos.detenido;
  if (ejemplo) [icono, tono, titulo, texto] = ["play-circulo", "azul", "Prueba terminada", "Así te corregirá la app cuando hagas tú el ejercicio. Esta prueba no se guarda ni la ve tu fisioterapeuta."];
  else if (pendiente) texto = "Ahora no hay conexión. La serie está guardada en este móvil y se enviará sola cuando vuelvas a abrir la app con internet.";
  const g = S.guiada;
  if (g) g.hechas++;
  const siguiente = g && g.cola[g.i + 1];
  hablar(titulo);
  const unidad = ej.por_tiempo ? "s" : "";
  let botones;
  if (g) {
    botones = `<button class="btn" id="b1">${siguiente ? `${ic("play", "peq")} Siguiente: ${esc(nombreVisible(siguiente.ejercicio))}` : `${ic("medalla", "peq")} Terminar sesión`}</button>
      ${resultado === "cortafuegos" ? `<button class="btn secundario" id="b3">${ic("play-circulo", "peq")} Ver vídeo explicativo</button>` : ""}
      <button class="btn fantasma" id="b2">Salir de la sesión</button>`;
  } else {
    botones = `${resultado === "cortafuegos"
      ? `<button class="btn" id="b1">${ic("play-circulo", "peq")} Ver vídeo explicativo</button>`
      : `<button class="btn" id="b1">${ic("repetir", "peq")} Hacer otra serie</button>`}
      <button class="btn secundario" id="b2">Volver a mi plan</button>`;
  }
  pintar(`<main class="pantalla resultado">
    ${barraSesion()}
    <div class="grande ${tono}">${ic(icono)}</div><h2>${titulo}</h2><p id="r-texto">${texto}</p>
    <div class="resumen-serie" id="r-resumen">
      <div><b id="r-reps">${repeticiones ?? "–"}</b><span>${ej.por_tiempo ? "segundos" : "repeticiones"}</span></div>
      <div><b id="r-err">${errores ?? "–"}</b><span>errores</span></div>
      <div><b>${duracion != null ? `${Math.floor(duracion / 60)}:${String(duracion % 60).padStart(2, "0")}` : "–"}</b><span>duración</span></div>
    </div>
    <p class="comparacion" id="r-comp" hidden></p>
    ${ejemplo ? "" : `<section class="tarjeta valoracion" aria-label="Cómo te has sentido">
      <h3>¿Has notado dolor?</h3>
      <div class="cara-dolor" id="v-cara" aria-live="polite"><span>👆</span><small>Toca un número</small></div>
      <div class="escala-dolor" role="group" aria-label="Dolor de 0 a 10">${Array.from({ length: 11 }, (_, n) =>
    `<button type="button" data-dolor="${n}" style="--n:${n}" aria-pressed="false">${n}</button>`).join("")}</div>
      <div class="escala-pie"><span>Nada</span><span>Máximo</span></div>
      <h3>¿Cómo te ha resultado?</h3>
      <div class="segmentado" role="group" aria-label="Esfuerzo">
        <button type="button" data-esfuerzo="1" aria-pressed="false">Fácil</button>
        <button type="button" data-esfuerzo="2" aria-pressed="false">Bien</button>
        <button type="button" data-esfuerzo="3" aria-pressed="false">Difícil</button></div>
    </section>`}
    <div class="alerta parar" id="r-parar" role="alert" hidden>${ic("alerta")}<span><b>Para por hoy.</b> ${TEXTO_DOLOR}
      <button type="button" class="btn" id="r-parar-btn">Parar por hoy</button></span></div>
    <div class="fila-btns">${botones}</div></main>`, () => {
    const val = { dolor: null, esfuerzo: null };
    let enviado = "", reloj = null, avisado = false;
    // Se manda sola a los 2 s de contestar (por si corrige), al salir de la pantalla o al cerrar la app
    const enviarValoracion = async () => {
      clearTimeout(reloj);
      const cuerpo = JSON.stringify({ ...val, ...(fecha ? { fecha } : {}) });
      if (ejemplo || cuerpo === enviado || (val.dolor == null && val.esfuerzo == null)) return;
      enviado = cuerpo;
      if (pendiente) return SerieMovil.valorarPendiente(pendiente, val);
      try {
        await api("/api/valoracion", { method: "POST", body: cuerpo, keepalive: true });
        if (val.dolor >= DOLOR_ALTO && !avisado) { avisado = true; aviso("Gracias. Tu fisioterapeuta verá que has tenido dolor."); }
      } catch (e) { enviado = ""; aviso("No se ha podido guardar cómo te has sentido"); }
    };
    const programar = () => { clearTimeout(reloj); reloj = setTimeout(enviarValoracion, 2000); };
    document.addEventListener("visibilitychange", function alOcultar() {
      if (!document.querySelector(".valoracion")) return document.removeEventListener("visibilitychange", alOcultar);
      if (document.visibilityState === "hidden") enviarValoracion();
    });
    app.querySelectorAll("[data-dolor]").forEach((b) => (b.onclick = () => {
      val.dolor = +b.dataset.dolor;
      app.querySelectorAll("[data-dolor]").forEach((x) => x.setAttribute("aria-pressed", x === b));
      const [, cara, txt] = caraDolor(val.dolor);
      document.getElementById("v-cara").innerHTML = `<span>${cara}</span><small>${val.dolor}/10 · ${txt}</small>`;
      // Con dolor alto, parar pasa a ser la opción principal; seguir queda a mano, pero en segundo plano
      const parar = val.dolor >= DOLOR_ALTO;
      document.getElementById("r-parar").hidden = !parar;
      document.getElementById("b1").classList.toggle("secundario", parar);
      programar();
    }));
    app.querySelectorAll("[data-esfuerzo]").forEach((b) => (b.onclick = () => {
      val.esfuerzo = +b.dataset.esfuerzo;
      app.querySelectorAll("[data-esfuerzo]").forEach((x) => x.setAttribute("aria-pressed", x === b));
      programar();
    }));
    const salir = async (accion) => { await enviarValoracion(); accion(); };
    document.getElementById("r-parar-btn").onclick = () => salir(salirGuiada);
    if (g) {
      document.getElementById("b1").onclick = () => salir(() => {
        g.i++;
        if (g.i < g.cola.length) ir(() => pasoGuiado({ descanso: 30 }), { reemplazar: true });
        else ir(sesionCompletada, { reemplazar: true });
      });
      document.getElementById("b2").onclick = () => salir(salirGuiada);
      const b3 = document.getElementById("b3");
      if (b3) b3.onclick = () => salir(() => { S.guiada = null; ir(() => detalleEjercicio(ej.nombre, texto), { reemplazar: true }); });
    } else {
      document.getElementById("b1").onclick = () => salir(() => resultado === "cortafuegos"
        ? ir(() => detalleEjercicio(ej.nombre, texto), { reemplazar: true })
        : ir(() => detalleEjercicio(ej.nombre), { reemplazar: true }));
      document.getElementById("b2").onclick = () => salir(() => inicio(() => pacienteInicio("hoy")));
    }
    if (ejemplo || pendiente) return;
    // Lo que ha medido el motor en esta serie y la comparación con la anterior del mismo ejercicio
    api("/api/mi-historial").then((h) => {
      const actual = h[0];
      if (!actual || actual.ejercicio !== ej.nombre || !document.getElementById("r-reps")) return;
      document.getElementById("r-reps").textContent = actual.repeticiones;
      document.getElementById("r-err").textContent = actual.errores;
      const previa = h.slice(1).find((s) => s.ejercicio === ej.nombre);
      if (!previa) return;
      const dif = actual.repeticiones - previa.repeticiones, difErr = previa.errores - actual.errores;
      const cuando = cuandoFue(previa.fecha);
      const comp = document.getElementById("r-comp");
      const u = (n) => ej.por_tiempo ? `${n} s` : `${n} ${n === 1 ? "rep" : "reps"}`;
      if (dif > 0) { comp.textContent = `+${u(dif)} que ${cuando}`; comp.className = "comparacion sube"; }
      else if (dif === 0 && difErr > 0) { comp.textContent = `${difErr} ${difErr === 1 ? "error" : "errores"} menos que ${cuando}`; comp.className = "comparacion sube"; }
      else if (dif === 0) { comp.textContent = `Igual que ${cuando}`; comp.className = "comparacion"; }
      else { comp.textContent = `${u(-dif)} menos que ${cuando}. Hay días mejores y peores: lo importante es la constancia.`; comp.className = "comparacion"; }
      comp.hidden = false;
    }).catch(() => { });
    if (g) return;
    // Progreso del plan de hoy en este ejercicio (si el fisio lo ha recetado) y celebración si ya está todo
    api("/api/mi-plan").then((p) => {
      S.plan = p.plan;
      const item = p.plan.find((x) => x.ejercicio === ej.nombre);
      if (!item) return;
      const linea = document.createElement("p");
      linea.className = "receta";
      const todo = p.plan.length && !p.plan.some(tocaHoy);
      linea.textContent = todo ? "¡Has completado todo el plan de hoy!"
        : item.completado_hoy ? `Has completado las ${item.series} series de hoy de ${nombreVisible(ej.nombre)}.`
          : `Llevas ${item.hechas_hoy} de ${item.series} series de hoy de ${nombreVisible(ej.nombre)}.`;
      document.getElementById("r-texto")?.after(linea);
      if (todo && item.hechas_hoy === item.series) {
        const main = document.querySelector(".resultado");
        main?.classList.add("celebracion");
        main?.insertAdjacentHTML("afterbegin", `<div class="confeti" aria-hidden="true">${Array.from({ length: 18 }, (_, i) => `<i style="--i:${i}"></i>`).join("")}</div>`);
      }
    }).catch(() => { });
  });
}

// ─── Fisioterapeuta ───────────────────────────────────────────────────────────
async function fisioInicio() {
  pintar(`<div class="cargando">Cargando…</div>`);
  let pacientes;
  try { pacientes = await api("/api/fisio/pacientes"); } catch (e) { return pintarError(e, fisioInicio); }
  const ajustes = `<span class="acciones-cab"><button class="btn-icono" id="metricas" aria-label="Resultados del piloto" title="Resultados del piloto">${ic("grafica")}</button>
    <button class="btn-icono" id="ajustes" aria-label="Ajustes" title="Ajustes">${ic("ajustes")}</button></span>`;
  const activos = pacientes.filter((p) => p.ultima && p.ultima.slice(0, 10) >= haceDias(6)).length;
  const conPlan = pacientes.filter((p) => p.adherencia != null);
  const adhMedia = conPlan.length ? Math.round(conPlan.reduce((a, p) => a + p.adherencia, 0) / conPlan.length) : null;
  // Pacientes que necesitan que el fisio haga algo (alertas graves o medias), los más urgentes primero
  const urgencia = (p) => (p.alertas.some((a) => a.gravedad === "alta") ? 0 : p.alertas.some((a) => a.gravedad === "media") ? 1 : 2);
  const atencion = pacientes.filter((p) => urgencia(p) < 2).sort((a, b) => urgencia(a) - urgencia(b));
  const sugs = pacientes.flatMap((p) => sugVigentes(p.id, p.sugerencias).map((s) => [p, s]));
  S.pacientes = pacientes;
  pintar(`<main class="pantalla">${cabecera("Mis pacientes", { atras: false, derecha: ajustes })}
    <div class="contenido sin-tabs tablero">
      <section class="col-resumen">
      <div class="saludo saludo-fisio"><p class="fecha">${hoyLargo()}</p>
        <h2>${saludoHora()}${S.usuario.nombre && S.usuario.nombre !== "Fisioterapeuta" ? `, ${esc(S.usuario.nombre.split(" ")[0])}` : ""}</h2>
        <p>${atencion.length ? `${atencion.length} ${atencion.length === 1 ? "paciente necesita" : "pacientes necesitan"} tu atención hoy.` : "Tus pacientes van bien hoy."}</p></div>
      ${S.usuario.clinica ? `<p class="clinica">${ic("clinica", "mini")} ${esc(S.usuario.clinica)}</p>` : ""}
      ${atencion.length ? `<h3 class="seccion-tit" style="margin-top:4px">Requieren atención <small>${atencion.length}</small></h3>
      <div class="atencion">${atencion.slice(0, 6).map(tarjetaAtencion).join("")}</div>`
      : `<div class="todo-bien">${ic("check-circulo")}<span><b>Todo en orden</b>Ningún paciente necesita que hagas nada ahora.</span></div>`}
      ${sugs.length ? `<div data-sugs><h3 class="seccion-tit">Cambios de nivel sugeridos <small>${sugs.length}</small></h3>
        <div class="sugerencias">${sugs.slice(0, 5).map(([p, s]) => tarjetaSugerencia(p.id, s, p.nombre)).join("")}</div></div>` : ""}
      <div class="kpis" style="margin:16px 0 4px">
        <div class="kpi">${ic("usuarios", "peq")}<b>${pacientes.length}</b><span>pacientes</span></div>
        <div class="kpi">${ic("actividad", "peq")}<b>${activos}</b><span>activos esta semana</span></div>
        <div class="kpi">${ic("diana", "peq")}<b>${adhMedia ?? "–"}${adhMedia != null ? "%" : ""}</b><span>adherencia media al plan</span></div>
      </div>
      </section>
      <section class="col-lista">
      <h3 class="seccion-tit">Todos</h3>
      <div class="buscador-caja">${ic("buscar", "peq")}<input class="buscador" id="buscar" type="search" placeholder="Buscar paciente" aria-label="Buscar paciente"></div>
      <div class="lista" id="lista"></div>
      <div class="pie-fijo"><button class="btn" id="nuevo">${ic("usuario-mas", "peq")} Nuevo paciente</button></div>
      </section>
    </div></main>`, () => {
    const pintarLista = (filtro = "") => {
      const f = filtro.trim().toLowerCase();
      const visibles = pacientes.filter((p) => p.nombre.toLowerCase().includes(f));
      document.getElementById("lista").innerHTML = visibles.length ? visibles.map((p) => `
        <button class="item" data-pac="${p.id}">
          ${avatar(p.nombre)}
          <span class="txt"><b>${esc(p.nombre)}</b>
            <small>${p.edad ? p.edad + " años · " : ""}${p.series} series · ${p.ultima ? "última: " + fechaCorta(p.ultima) : "sin sesiones"}</small></span>
          ${etiquetaAdherencia(p.adherencia, p.plan_nuevo)}</button>`).join("")
        : vacioHtml("usuarios", pacientes.length ? "Ningún paciente coincide." : "Aún no tienes pacientes. Da de alta el primero.");
      app.querySelectorAll("#lista [data-pac]").forEach((b) => (b.onclick = () => ir(() => fisioPaciente(+b.dataset.pac, "plan"))));
    };
    pintarLista();
    activarAtencion(app);
    activarSugerencias(app, (id, ej, nivel) => cambiarNivel(id, (pacientes.find((p) => p.id === id) || {}).nombre || "", ej, nivel));
    document.getElementById("buscar").oninput = (e) => pintarLista(e.target.value);
    document.getElementById("nuevo").onclick = hojaNuevoPaciente;
    document.getElementById("ajustes").onclick = hojaAjustesFisio;
    document.getElementById("metricas").onclick = () => ir(fisioMetricas);
  });
}

/* Bandeja «Requieren atención»: el motivo y la acción más útil a un toque */
const BAJAR_NIVEL = { avanzado: "intermedio", intermedio: "principiante" };
function tarjetaAtencion(p) {
  const reales = p.alertas.filter((x) => x.gravedad !== "info");
  const a = reales[0];
  const acciones = [];
  if (a.tipo === "sin_sesiones") acciones.push(`<button data-acc="invitar" data-id="${p.id}">${ic("qr", "mini")} Reenviar acceso</button>`);
  // Solo si el ejercicio está en su plan y se puede aligerar; en principiante se quita una serie
  const enPlan = a.ejercicio && (p.plan || []).find((x) => x.ejercicio === a.ejercicio);
  if ((a.tipo === "tecnica" || a.tipo === "dolor") && enPlan && (BAJAR_NIVEL[enPlan.nivel] || enPlan.series > 1))
    acciones.push(`<button data-acc="bajar" data-id="${p.id}" data-ej="${esc(a.ejercicio)}">${ic("tendencia", "mini")} ${BAJAR_NIVEL[enPlan.nivel] ? "Bajar nivel" : "Quitar una serie"}</button>`);
  if (a.tipo === "inactivo" || a.tipo === "adherencia_baja" || a.tipo === "dolor")
    acciones.push(`<button data-acc="nota" data-id="${p.id}">${ic("enviar", "mini")} Mensaje</button>`);
  acciones.push(`<button data-acc="plan" data-id="${p.id}">${ic("plan", "mini")} Ajustar plan</button>`);
  return `<div class="aviso-pac ${a.gravedad} con-acciones">
    <button class="aviso-cab" data-acc="ver" data-id="${p.id}">${avatar(p.nombre)}
      <span class="txt"><b>${esc(p.nombre)}</b><span>${esc(textoAviso(a.texto))}${reales.length > 1 ? ` · ${reales.length === 2 ? "1 aviso más" : `${reales.length - 1} avisos más`}` : ""}</span></span>
      <span class="flecha">${ic("flecha")}</span></button>
    <div class="acciones-rapidas">${acciones.join("")}</div></div>`;
}
/* Sugerencias de nivel (adherencia.py): la app propone, el fisio decide. «Ahora no» las oculta una semana en este equipo. */
const claveSug = (id, s) => `sugerencia:${id}|${s.ejercicio}|${s.nivel}|${s.tipo}`;
const sugVigentes = (id, lista) => (lista || []).filter((s) => !(leer(claveSug(id, s)) > haceDias(7)));
function tarjetaSugerencia(id, s, nombre) {
  return `<div class="sugerencia ${s.tipo}"><span class="ic-caja">${ic(s.tipo === "subir" ? "tendencia" : "alerta", "peq")}</span>
    <div class="txt">${nombre ? `<small>${esc(nombre)}</small>` : ""}<b>${esc(s.texto)}</b><p>${esc(s.motivo)}</p>
      <div class="sug-btns">${s.nivel_nuevo ? `<button data-sug-si="${id}|${esc(s.ejercicio)}|${s.nivel_nuevo}">${s.tipo === "subir" ? "Subir nivel" : "Bajar nivel"}</button>` : ""}
        <button class="no" data-sug-no="${esc(claveSug(id, s))}">Ahora no</button></div></div></div>`;
}
function activarSugerencias(raiz, aplicar) {
  const quitar = (b) => { const c = b.closest(".sugerencia"), lista = c.parentElement; c.remove(); if (!lista.children.length) lista.closest("[data-sugs]")?.remove(); };
  raiz.querySelectorAll("[data-sug-no]").forEach((b) => (b.onclick = () => { guardar(b.dataset.sugNo, isoLocal(new Date())); quitar(b); }));
  raiz.querySelectorAll("[data-sug-si]").forEach((b) => (b.onclick = async () => {
    const [id, ej, nivel] = b.dataset.sugSi.split("|");
    b.disabled = true;
    try { await aplicar(+id, ej, nivel); quitar(b); } catch (e) { aviso(e.message); b.disabled = false; }
  }));
}
/* Cambia el nivel de un ejercicio del plan guardado, con «Deshacer» */
async function cambiarNivel(id, nombre, ej, nivel) {
  const d = await api(`/api/fisio/pacientes/${id}/historial`);
  const copia = () => d.plan.map((x) => ({ ejercicio: x.ejercicio, nivel: x.nivel, series: x.series, dias_semana: x.dias_semana }));
  const plan = copia(), it = plan.find((x) => x.ejercicio === ej);
  if (!it) throw new Error(`${nombreVisible(ej)} ya no está en su plan`);
  it.nivel = nivel;
  const guardarPlan = (nuevo) => api(`/api/fisio/pacientes/${id}/plan`, { method: "PUT", body: JSON.stringify({ plan: nuevo }) });
  await guardarPlan(plan);
  aviso(`${nombre} · ${nombreVisible(ej)}: nivel ${nivel}`, { accion: "Deshacer", alPulsar: () => guardarPlan(copia()).then(() => aviso("Plan como estaba"), (e) => aviso(e.message)) });
}

function activarAtencion(raiz) {
  raiz.querySelectorAll("[data-acc]").forEach((b) => (b.onclick = async () => {
    const id = +b.dataset.id, p = (S.pacientes || []).find((x) => x.id === id) || { nombre: "" };
    const acc = b.dataset.acc;
    if (acc === "ver" || acc === "plan") return ir(() => fisioPaciente(id, "plan"));
    if (acc === "nota") {
      const d = await api(`/api/fisio/pacientes/${id}/historial`).catch(() => ({}));
      return hojaNota(id, p.nombre, d.nota && d.nota.texto, () => aviso(`Mensaje enviado a ${p.nombre}`));
    }
    b.disabled = true;
    try {
      if (acc === "invitar") hojaInvitacion(p.nombre, await api(`/api/fisio/pacientes/${id}/invitacion`, { method: "POST" }));
      if (acc === "bajar") {
        const d = await api(`/api/fisio/pacientes/${id}/historial`);
        const item = d.plan.find((x) => x.ejercicio === b.dataset.ej);
        if (!item) { aviso(`${nombreVisible(b.dataset.ej)} no está en su plan`); return ir(() => fisioPaciente(id, "plan")); }
        const copia = () => d.plan.map((x) => ({ ejercicio: x.ejercicio, nivel: x.nivel, series: x.series, dias_semana: x.dias_semana }));
        const plan = copia();
        const it = plan.find((x) => x.ejercicio === b.dataset.ej);
        if (BAJAR_NIVEL[it.nivel]) it.nivel = BAJAR_NIVEL[it.nivel]; else it.series = Math.max(1, it.series - 1);
        const guardarPlan = (nuevo) => api(`/api/fisio/pacientes/${id}/plan`, { method: "PUT", body: JSON.stringify({ plan: nuevo }) });
        await guardarPlan(plan);
        aviso(`${p.nombre} · ${nombreVisible(it.ejercicio)}: ${BAJAR_NIVEL[item.nivel] ? "nivel " + it.nivel : `${it.series} ${it.series === 1 ? "serie" : "series"} al día`}`, {
          accion: "Deshacer", alPulsar: () => guardarPlan(copia()).then(() => aviso("Plan como estaba"), (e) => aviso(e.message)),
        });
      }
    } catch (e) { aviso(e.message); }
    b.disabled = false;
  }));
}

/* Mensaje corto del fisio que el paciente ve al abrir la app */
const SUGERENCIAS_NOTA = ["¡Muy bien esta semana! Sigue así.", "Si notas dolor, baja el ritmo y avísame.",
  "Intenta no saltarte días: mejor poco cada día.", "Cuida la técnica antes que la velocidad."];
function hojaNota(id, nombre, actual, alGuardar) {
  abrirHoja(`<h2>Mensaje para ${esc(nombre)}</h2>
    <p class="ayuda" style="margin-top:-6px">Lo verá en su pantalla de inicio al abrir la app.</p>
    <div class="chips" style="margin-bottom:10px">${SUGERENCIAS_NOTA.map((t) => `<button type="button" class="chip" data-sug="${esc(t)}">${esc(t)}</button>`).join("")}</div>
    <div class="campo"><textarea id="nota-txt" maxlength="280" rows="4" placeholder="Escribe un mensaje corto">${esc(actual || "")}</textarea>
      <small class="ayuda" id="nota-cuenta"></small></div>
    <div class="fila-btns"><button class="btn" id="nota-guardar">${ic("enviar", "peq")} Enviar mensaje</button>
      ${actual ? `<button class="btn fantasma" id="nota-quitar">Quitar mensaje</button>` : `<button class="btn fantasma" data-cerrar>Cancelar</button>`}</div>`, (hoja) => {
    const txt = hoja.querySelector("#nota-txt"), cuenta = hoja.querySelector("#nota-cuenta");
    const contar = () => (cuenta.textContent = `${txt.value.length}/280`);
    txt.oninput = contar; contar();
    hoja.querySelectorAll("[data-sug]").forEach((c) => (c.onclick = () => { txt.value = c.dataset.sug; contar(); txt.focus(); }));
    const enviar = async (texto) => {
      try {
        const r = await api(`/api/fisio/pacientes/${id}/nota`, { method: "PUT", body: JSON.stringify({ texto }) });
        cerrarHoja(); alGuardar && alGuardar(r.nota);
      } catch (e) { aviso(e.message); }
    };
    hoja.querySelector("#nota-guardar").onclick = () => enviar(txt.value);
    const quitar = hoja.querySelector("#nota-quitar");
    if (quitar) quitar.onclick = () => enviar("");
  });
}

/* Escritorio (pantallas anchas): la lista de pacientes queda a la izquierda de la ficha */
const esEscritorio = () => matchMedia("(min-width: 1000px)").matches;
function conLateral(html, id) {
  if (!esEscritorio() || !S.pacientes) return html;
  return `<div class="escritorio"><aside class="lateral">
      <div class="lateral-cab"><button class="btn-texto" data-lat-inicio>${ic("usuarios", "peq")} Mis pacientes</button></div>
      <div class="lista">${S.pacientes.map((p) => `<button class="item ${p.id === id ? "sel" : ""}" data-lat="${p.id}">${avatar(p.nombre)}
        <span class="txt"><b>${esc(p.nombre)}</b><small>${p.ultima ? "última: " + fechaCorta(p.ultima) : "sin sesiones"}</small></span>
        ${p.alertas.some((a) => a.gravedad === "alta") ? `<span class="punto-alerta" title="Requiere atención"></span>` : etiquetaAdherencia(p.adherencia, p.plan_nuevo)}</button>`).join("")}</div>
    </aside><div class="principal">${html}</div></div>`;
}
function activarLateral() {
  app.querySelectorAll("[data-lat]").forEach((b) => (b.onclick = () => ir(() => fisioPaciente(+b.dataset.lat, "plan"), { reemplazar: true })));
  const ini = app.querySelector("[data-lat-inicio]");
  if (ini) ini.onclick = () => inicio(() => fisioInicio());
}
// Al pasar de móvil a escritorio (o al revés) se repinta la vista actual
matchMedia("(min-width: 1000px)").addEventListener?.("change", () => {
  if (S.usuario && S.usuario.rol === "fisio" && pila.length && !sinGuardar && !document.querySelector(".directo")) pila[pila.length - 1]();
});

function etiquetaAdherencia(adh, planNuevo) {
  if (adh == null && planNuevo) return `<span class="adh" title="Se medirá cuando lleve unos días">plan nuevo</span>`;
  if (adh == null) return `<span class="adh" title="Sin plan asignado">sin plan</span>`;
  const clase = adh >= 80 ? "ok" : adh >= 50 ? "media" : "baja";
  return `<span class="adh ${clase}" title="Adherencia al plan (7 días)">${adh}%</span>`;
}

function hojaNuevoPaciente() {
  abrirHoja(`<h2>Nuevo paciente</h2>
    <form id="f-nuevo" novalidate>
      <div class="campo"><label for="n-nombre">Nombre</label><input id="n-nombre" autocapitalize="words" maxlength="80" required></div>
      <div class="campo"><label for="n-correo">Correo (opcional)</label><input id="n-correo" type="email" autocomplete="off" maxlength="120">
        <small class="ayuda">Para entrar en la app. Si no tiene, usará el código que te daremos.</small></div>
      <div class="campo"><label for="n-edad">Edad</label><input id="n-edad" inputmode="numeric" pattern="[0-9]*" maxlength="3"></div>
      <div class="campo"><label for="n-notas">Lesión / notas</label><textarea id="n-notas" maxlength="2000" placeholder="p. ej. Prótesis de rodilla derecha"></textarea></div>
      <div class="dos-col">
        <div class="campo"><label for="n-p1">Contraseña</label><input id="n-p1" type="password" autocomplete="new-password" placeholder="Opcional"></div>
        <div class="campo"><label for="n-p2">Repetir</label><input id="n-p2" type="password" autocomplete="new-password"></div>
      </div>
      <p class="ayuda">Si la dejas vacía, te daremos un enlace y un QR para que el paciente cree la suya desde su móvil.</p>
      <p class="error" id="n-err"></p>
      <div class="fila-btns"><button class="btn" type="submit">Dar de alta</button>
      <button class="btn fantasma" type="button" data-cerrar>Cancelar</button></div>
    </form>`, (hoja) => {
    hoja.querySelector("#f-nuevo").onsubmit = async (e) => {
      e.preventDefault();
      const v = (id) => hoja.querySelector(id).value;
      try {
        const r = await api("/api/fisio/pacientes", {
          method: "POST", body: JSON.stringify({
            nombre: v("#n-nombre"), correo: v("#n-correo"), edad: v("#n-edad"), notas: v("#n-notas"), password: v("#n-p1"), password2: v("#n-p2"),
          }),
        });
        cerrarHoja(); aviso(`${r.nombre} dado de alta. Ahora asígnale su plan.`);
        ir(() => fisioPaciente(r.id, "plan"));
        if (!r.invitacion) setTimeout(() => abrirHoja(`<h2>${esc(r.nombre)} ya puede entrar</h2>
          <p class="privacidad-txt">Dale este código y la contraseña que has elegido.${r.correo ? ` También puede entrar con <b>${esc(r.correo)}</b>.` : ""}</p>
          <div class="codigo-acceso"><small>Su código</small><b>${esc(codigoBonito(r.codigo))}</b></div>
          <button class="btn" data-cerrar>Entendido</button>`), 400);
        if (r.invitacion) setTimeout(() => hojaInvitacion(r.nombre, r.invitacion), 400);
      } catch (err) { hoja.querySelector("#n-err").textContent = err.message; }
    };
  });
}

function hojaAjustesFisio() {
  abrirHoja(`<h2>Ajustes</h2>
    ${selectorTema()}
    ${window.DEMO ? "" : `<h3 class="ajuste-tit">Mi clínica</h3><div id="bloque-clinica"><p class="ayuda">Cargando…</p></div>`}
    ${bloqueAvisos()}
    <h3 class="ajuste-tit">Contraseña</h3>
    <form id="f-pass" novalidate>
      <div class="campo"><label for="a-act">Contraseña actual</label><input id="a-act" type="password" autocomplete="current-password"></div>
      <div class="dos-col">
        <div class="campo"><label for="a-n1">Nueva</label><input id="a-n1" type="password" autocomplete="new-password"></div>
        <div class="campo"><label for="a-n2">Repetir</label><input id="a-n2" type="password" autocomplete="new-password"></div>
      </div>
      <p class="error" id="a-err"></p>
      <div class="fila-btns">
        <button class="btn" type="submit">${ic("llave", "peq")} Cambiar contraseña</button>
        <button class="btn secundario" type="button" id="salir">${ic("salir", "peq")} Cerrar sesión</button>
      </div>
    </form>`, (hoja) => {
    activarSelectorTema(hoja);
    if (!window.DEMO) pintarClinica(hoja.querySelector("#bloque-clinica"));
    activarAvisos(hoja, "fisio");
    hoja.querySelector("#salir").onclick = () => { cerrarHoja(); cerrarSesion(); };
    hoja.querySelector("#f-pass").onsubmit = async (e) => {
      e.preventDefault();
      const v = (id) => hoja.querySelector(id).value;
      try {
        await api("/api/fisio/password", { method: "POST", body: JSON.stringify({ actual: v("#a-act"), nueva: v("#a-n1"), nueva2: v("#a-n2") }) });
        cerrarHoja(); aviso("Contraseña cambiada");
      } catch (err) { hoja.querySelector("#a-err").textContent = err.message; }
    };
  });
}

async function fisioPaciente(id, tab) {
  pintar(`<div class="cargando">Cargando…</div>`);
  let datos;
  try { datos = await api(`/api/fisio/pacientes/${id}/historial`); } catch (e) { return pintarError(e, () => fisioPaciente(id, tab)); }
  const { nombre, sesiones } = datos;
  const r = resumen(sesiones);
  const pestañas = tabs(tab, [["plan", "plan", "Plan"], ["progreso", "tendencia", "Progreso"], ["sesiones", "calendario", "Sesiones"], ["informe", "documento", "Informe"]]);
  const vacio = vacioHtml("calendario", `${esc(nombre)} todavía no tiene entrenamientos registrados.`);
  let cuerpo;

  if (tab === "plan") {
    return fisioPlan(id, datos, pestañas);
  } else if (tab === "informe") {
    let inf;
    try { inf = await api(`/api/fisio/pacientes/${id}/resumen`); } catch (e) { return pintarError(e, () => fisioPaciente(id, tab)); }
    cuerpo = informeHtml(id, inf);
  } else if (tab === "progreso") {
    const nombresEj = [...new Set(sesiones.map((s) => s.ejercicio))];
    cuerpo = `<div class="kpis" style="margin-top:6px">
        <div class="kpi">${ic("actividad", "peq")}<b>${r.series}</b><span>series</span></div>
        <div class="kpi">${ic("calendario", "peq")}<b>${r.dias30}</b><span>días (últ. 30)</span></div>
        <div class="kpi">${ic("check-circulo", "peq")}<b>${r.correcto ?? "–"}${r.correcto != null ? "%" : ""}</b><span>correcto</span></div>
      </div>
      ${sesiones.length ? bloqueProgreso(nombresEj, sesiones) : vacio}`;
  } else {
    const porDia = {};
    sesiones.forEach((s) => (porDia[s.fecha.slice(0, 10)] ||= []).unshift(s));
    const recientes = haceDias(7);
    cuerpo = sesiones.length ? `<div class="lista dias" style="margin-top:6px">${Object.keys(porDia).sort().reverse().map((d, n) => {
      const porEj = {}, delDia = porDia[d];
      delDia.forEach((s) => (porEj[s.ejercicio] ||= []).push(s));
      const errores = delDia.reduce((t, s) => t + s.errores, 0), dolor = Math.max(...delDia.map((s) => s.dolor ?? -1));
      const sinInforme = delDia.every((s) => s.adjuntos === false);
      // Se abren el último día y los de esta semana con algo que mirar; el resto, plegado con su resumen
      const abierto = n === 0 || (d >= recientes && (dolor >= DOLOR_ALTO || delDia.some((s) => claseErrores(s) === "mal")));
      return `<details class="tarjeta dia" ${abierto ? "open" : ""}><summary><b>${mayus(fechaCorta(d))}</b>
          <span class="etiqueta">${delDia.length} ${delDia.length === 1 ? "serie" : "series"}</span>
          <span class="etiqueta ${errores ? "regular" : "ok"}">${errores || "sin"} ${errores === 1 ? "error" : "errores"}</span>
          ${dolor >= 4 ? `<span class="etiqueta ${dolor >= DOLOR_ALTO ? "mal" : "regular"}">dolor ${dolor}/10</span>` : ""}<span class="flecha">${ic("flecha")}</span></summary>
        ${Object.entries(porEj).map(([ej, lista]) => lista.map((s, i) => `
          <div class="serie"><span><b>${esc(nombreVisible(ej))}</b> · serie ${i + 1}<br>
            <small class="etiqueta ${claseErrores(s)}">${s.repeticiones}${esPorTiempo(ej) ? "s" : (s.repeticiones === 1 ? " rep" : " reps")} · ${s.errores} ${s.errores === 1 ? "error" : "errores"} · ${esc(s.nivel)}</small>
            ${s.dolor != null || s.esfuerzo ? `<small class="etiqueta ${s.dolor >= DOLOR_ALTO ? "mal" : ""}">${[s.dolor != null ? `dolor ${s.dolor}/10` : "", ["", "le resultó fácil", "le resultó bien", "le resultó difícil"][s.esfuerzo] || ""].filter(Boolean).join(" · ")}</small>` : ""}</span>
            ${s.adjuntos === false ? "" : `<button data-serie='${esc(JSON.stringify({ fecha: d, ejercicio: ej, idx: i, ts: s.fecha, repeticiones: s.repeticiones, errores: s.errores, nivel: s.nivel, dolor: s.dolor, esfuerzo: s.esfuerzo }))}'>${ic(s.adjuntos === "video" ? "video" : "documento", "mini")} ${s.adjuntos === "video" ? "Vídeo e informe" : "Informe"}</button>`}</div>`).join("")).join("")}
        ${sinInforme ? `<p class="ayuda">De este día solo se guardaron los resultados, sin informe ni vídeo.</p>` : ""}
      </details>`;
    }).join("")}</div>` : vacio;
  }

  pintar(conLateral(`<main class="pantalla ficha">${cabecera(nombre, { derecha: botonPdf(id) })}<div class="contenido">${cuerpo}</div>${pestañas}</main>`, id), () => {
    activarLateral();
    activarProgreso();
    app.querySelectorAll("[data-tab]").forEach((b) => (b.onclick = () => ir(() => fisioPaciente(id, b.dataset.tab), { reemplazar: true })));
    app.querySelectorAll("[data-serie]").forEach((b) => (b.onclick = () => hojaSerie(id, JSON.parse(b.dataset.serie))));
  });
}

/* Pestaña "Informe": resumen automático (indicadores, hallazgos, valoración) y PDF para la historia o para el paciente. */
// La flecha dice hacia dónde va el valor; el color, si eso es bueno (el dolor que baja: ▼ verde)
const flechaTendencia = (i) => (i.tendencia === "estable" || !i.cambio ? "=" : i.cambio > 0 ? "▲" : "▼");
const GRAVEDAD_HALLAZGO = { alta: "alta", media: "media", info: "informativo", positivo: "positivo" };
const fechaIso = (iso) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "");
const numEs = (v) => String(v).replace(".", ",");

function informeHtml(id, inf) {
  const r = inf.resumen, p = r.periodo, c = r.clinico;
  const periodo = p.inicio ? `${fechaIso(p.inicio)} – ${fechaIso(p.fin)} · ${p.semanas} ${p.semanas === 1 ? "semana" : "semanas"}` : "Sin series registradas";
  const botones = `<div class="informe-pdfs">
      <a class="btn" href="/api/fisio/pacientes/${id}/informe.pdf" target="_blank" rel="noopener">${ic("documento")} PDF para la historia clínica</a>
      <a class="btn secundario" href="/api/fisio/pacientes/${id}/informe-paciente.pdf" target="_blank" rel="noopener">${ic("documento")} PDF para el paciente</a>
    </div>
    <p class="ayuda informe-aviso">Generado automáticamente a partir de los datos registrados. No sustituye la valoración clínica.</p>`;
  const resumenTxt = [].concat(c.resumen || []).join(" ");
  const cabecera = `<section class="tarjeta informe-bloque" aria-labelledby="inf-res"><h2 id="inf-res">Resumen</h2>
      <p class="informe-periodo">${esc(periodo)}</p><p>${esc(resumenTxt)}</p></section>`;
  if (r.vacio) return `<div class="informe-ficha">${cabecera}${vacioHtml("calendario", `${esc(inf.paciente.nombre)} todavía no tiene series registradas.`)}${botones}</div>`;
  const indicadores = r.indicadores.map((i) => {
    const t = i.tendencia, valor = i.valor == null ? "—" : numEs(i.clave === "dolor" ? i.valor.toFixed(1) : i.valor);
    const unidad = i.valor == null ? "" : ` <small>${esc(i.unidad)}</small>`;
    const flecha = t ? `<span class="tend ${esc(i.estado === "neutro" ? "estable" : t)}" role="img" aria-label="${{ "▲": "sube", "▼": "baja", "=": "se mantiene" }[flechaTendencia(i)]}${t === "estable" ? "" : `, ${esc(t)}`}">${flechaTendencia(i)}</span>` : "";
    return `<div class="indicador est-${esc(i.estado || "neutro")}"><h3>${esc(i.titulo)}</h3>
      <div class="valor"><b>${valor}</b>${unidad}${flecha}</div><p>${esc(i.detalle)}</p></div>`;
  }).join("");
  const hallazgos = r.hallazgos.length ? `<ul class="hallazgos">${r.hallazgos.map((h) =>
    `<li class="${esc(h.gravedad)}"><span class="punto" role="img" aria-label="${esc(GRAVEDAD_HALLAZGO[h.gravedad] || h.gravedad)}"></span><span>${esc(h.texto)}</span></li>`).join("")}</ul>`
    : `<p class="ayuda">Sin hallazgos relevantes.</p>`;
  return `<div class="informe-ficha">${cabecera}
    <div class="indicadores">${indicadores}</div>
    <section class="tarjeta informe-bloque" aria-labelledby="inf-hal"><h2 id="inf-hal">Hallazgos principales</h2>${hallazgos}</section>
    <section class="tarjeta informe-bloque" aria-labelledby="inf-val"><h2 id="inf-val">Síntesis y propuestas</h2>
      <p><b>${esc(c.conclusion)}</b></p>
      <ol class="recomendaciones">${(c.recomendaciones || []).map((x) => `<li>${esc(x)}</li>`).join("")}</ol></section>
    ${botones}</div>`;
}

/* Pestaña "Plan" del paciente: adherencia, alertas, editor del plan y protección de datos. */
async function fisioPlan(id, datos, pestañas) {
  const lista = await cargarEjercicios();
  const { nombre, plan, adherencia, alertas, consentimiento } = datos;
  let ficha = { edad: datos.edad ?? null, notas: datos.notas || "", correo: datos.correo || "" };
  const ajustesPac = datos.ajustes || { modo_mayor: false };
  let nota = datos.nota;
  // Estado editable: un registro por ejercicio del catálogo
  const estado = {};
  lista.forEach((e) => (estado[e.nombre] = { activo: false, nivel: "principiante", series: 3, dias_semana: 3 }));
  plan.forEach((p) => (estado[p.ejercicio] = { activo: true, nivel: p.nivel, series: p.series, dias_semana: p.dias_semana }));
  const porEj = Object.fromEntries(plan.map((p) => [p.ejercicio, p]));

  const contador = (ej, campo, txt, max) => `<div class="contador"><span>${txt}</span>
    <span class="ctrl"><button type="button" data-menos="${esc(ej)}|${campo}" aria-label="Menos ${txt}">−</button>
    <output data-valor="${esc(ej)}|${campo}">${estado[ej][campo]}</output>
    <button type="button" data-mas="${esc(ej)}|${campo}|${max}" aria-label="Más ${txt}">+</button></span></div>`;

  const filas = lista.map((e) => {
    const s = estado[e.nombre], p = porEj[e.nombre];
    return `<div class="fila-plan ${s.activo ? "activa" : ""}" data-fila="${esc(e.nombre)}" data-zona="${ZONA_EJ[e.nombre] || "otros"}">
      <div class="cab">${miniatura(e.nombre)}<b>${esc(nombreVisible(e.nombre))}
        ${p ? `<br><small class="receta" style="font-weight:400">${p.hechas_semana}/${p.objetivo_semana} series esta semana</small>` : ""}</b>
        <label class="interruptor"><input type="checkbox" data-activo="${esc(e.nombre)}" ${s.activo ? "checked" : ""} aria-label="Incluir ${esc(nombreVisible(e.nombre))} en el plan"><span></span></label></div>
      <div class="ajustes">
        <div class="segmentado peq" role="group" aria-label="Nivel">${NIVELES.map(([nid, txt]) =>
      `<button type="button" data-niv="${esc(e.nombre)}|${nid}" aria-pressed="${s.nivel === nid}">${txt}</button>`).join("")}</div>
        ${contador(e.nombre, "series", "Series al día", 10)}
        ${contador(e.nombre, "dias_semana", "Días por semana", 7)}
      </div></div>`;
  }).join("");

  const alertasReales = alertas.filter((a) => a.tipo !== "sin_plan");
  const sugs = sugVigentes(id, datos.sugerencias);
  const fichaHtml = () => `<div class="tarjeta nota-edit">
      <span class="ic-caja">${ic("documento", "peq")}</span>
      <div><b>Ficha${ficha.edad != null ? ` · ${ficha.edad} años` : ""}</b><p class="notas-clinicas">${ficha.notas ? esc(ficha.notas) : "Sin notas. Apunta aquí la lesión o lo que debas tener en cuenta."}</p></div>
      <button class="btn secundario" id="ficha">Editar</button></div>`;
  const notaHtml = () => `<div class="tarjeta nota-edit">
      <span class="ic-caja">${ic("enviar", "peq")}</span>
      <div><b>Mensaje para ${esc(nombre)}</b><p>${nota ? `«${esc(nota.texto)}» · ${fechaCorta(nota.fecha)}` : "Escríbele algo corto: lo verá al abrir la app."}</p></div>
      <button class="btn secundario" id="nota">${nota ? "Editar" : "Escribir"}</button></div>`;
  pintar(conLateral(`<main class="pantalla ficha">${cabecera(nombre, { derecha: botonPdf(id) })}<div class="contenido ficha-plan">
    <section class="fp-datos">
    ${plan.length && adherencia == null ? `<div class="alerta" style="margin-top:6px">${ic("info")}<span><b>Plan nuevo.</b> La adherencia aparecerá cuando ${esc(nombre)} haga la primera serie o pasen unos días.</span></div>`
      : plan.length ? `<div class="tarjeta semana" style="margin-top:6px">
      <div class="anillo" style="--p:${adherencia ?? 0}"><b>${adherencia ?? 0}%</b></div>
      <div><b>Adherencia al plan</b><p>${datos.plan_nuevo ? "Series hechas de las que tocaban desde que tiene el plan" : "Series hechas de las recetadas en los últimos 7 días"}</p></div></div>`
      : `<div class="alerta" style="margin-top:6px">${ic("info")}<span>${esc(nombre)} todavía no tiene plan. Activa los ejercicios que debe hacer y pulsa <b>Guardar plan</b>.</span></div>`}
    ${alertasReales.length ? `<h3 class="seccion-tit">Alertas</h3><div class="atencion">${alertasReales.map((a) =>
        `<div class="aviso-pac ${a.gravedad}"><span class="punto"></span><span class="txt">${esc(textoAviso(a.texto))}</span></div>`).join("")}</div>` : ""}
    ${sugs.length ? `<div data-sugs><h3 class="seccion-tit">Cambio de nivel sugerido</h3><div class="sugerencias">${sugs.map((s) => tarjetaSugerencia(id, s)).join("")}</div></div>` : ""}
    ${window.DEMO ? "" : `<div id="zona-ficha">${fichaHtml()}</div>`}
    <div id="zona-nota">${notaHtml()}</div>
    </section><section class="fp-plan">
    <h3 class="seccion-tit">Ejercicios recetados <button class="btn-texto" id="plantillas">${ic("plan", "mini")} Usar protocolo</button></h3>
    <div class="chips" role="group" aria-label="Zona del cuerpo">${ZONAS.map(([z, t], i) =>
      `<button class="chip" data-zona-f="${z}" aria-pressed="${i === 0}">${t}</button>`).join("")}</div>
    <div class="lista" id="filas-plan">${filas}</div>
    <div class="pie-fijo" style="bottom:calc(66px + var(--seguro-abajo))"><button class="btn" id="guardar-plan">${ic("guardar", "peq")} Guardar plan</button></div>
    </section><section class="fp-mas">
    <div class="tarjeta acceso">
      <div><b>${ic("usuario", "peq")} Modo persona mayor</b><p>Letra y botones más grandes, solo su plan en pantalla y la app le cuenta las repeticiones en voz alta.</p></div>
      <label class="interruptor"><input type="checkbox" id="modo-mayor" ${ajustesPac.modo_mayor ? "checked" : ""} aria-label="Modo persona mayor para ${esc(nombre)}"><span></span></label>
    </div>
    <div class="tarjeta acceso">
      <div><b>${ic("qr", "peq")} Acceso del paciente</b><p>Envíale un enlace o enséñale el QR para que entre desde su móvil y cree su contraseña.${datos.codigo ? ` Su código es <b>${esc(codigoBonito(datos.codigo))}</b>.` : ""}</p></div>
      <button class="btn secundario" id="invitar">Invitar</button>
    </div>
    <div class="zona-peligro">
      <h3 class="seccion-tit" style="margin-top:0">Protección de datos</h3>
      <p>${consentimiento ? `Consentimiento ${consentimiento.vigente ? "aceptado" : "de una versión anterior, aceptado"} el ${fechaCorta(consentimiento.fecha, false)}.` : "El paciente aún no ha aceptado el consentimiento: se le pedirá al entrar en la app."}</p>
      <p>Borrar al paciente elimina para siempre sus sesiones, informes y vídeos (derecho de supresión).</p>
      <button class="btn borde-rojo" id="borrar">${ic("papelera", "peq")} Borrar paciente y todos sus datos</button>
    </div></section>
  </div>${pestañas}</main>`, id), () => {
    activarLateral();
    sinGuardar = false;
    const cambio = () => {
      sinGuardar = true;
      document.getElementById("guardar-plan").innerHTML = `${ic("guardar", "peq")} Guardar cambios`;
    };
    const refrescar = (ej) => {
      cambio();
      const fila = app.querySelector(`[data-fila="${CSS.escape(ej)}"]`);
      fila.classList.toggle("activa", estado[ej].activo);
      fila.querySelectorAll("[data-niv]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.niv.split("|")[1] === estado[ej].nivel));
      fila.querySelectorAll("[data-valor]").forEach((o) => (o.textContent = estado[ej][o.dataset.valor.split("|")[1]]));
    };
    // Aquí la sugerencia se aplica al borrador: el fisio la revisa con lo demás y guarda
    activarSugerencias(app, (_id, ej, nivel) => {
      estado[ej].nivel = nivel; refrescar(ej);
      app.querySelector(`[data-fila="${CSS.escape(ej)}"]`).scrollIntoView({ block: "center", behavior: "smooth" });
      aviso(`${nombreVisible(ej)} en nivel ${nivel}. Pulsa «Guardar cambios»`);
    });
    app.querySelectorAll("[data-activo]").forEach((c) => (c.onchange = () => { estado[c.dataset.activo].activo = c.checked; refrescar(c.dataset.activo); }));
    app.querySelectorAll("[data-niv]").forEach((b) => (b.onclick = () => { const [ej, n] = b.dataset.niv.split("|"); estado[ej].nivel = n; refrescar(ej); }));
    app.querySelectorAll("[data-menos]").forEach((b) => (b.onclick = () => { const [ej, c] = b.dataset.menos.split("|"); estado[ej][c] = Math.max(1, estado[ej][c] - 1); refrescar(ej); }));
    app.querySelectorAll("[data-mas]").forEach((b) => (b.onclick = () => { const [ej, c, max] = b.dataset.mas.split("|"); estado[ej][c] = Math.min(+max, estado[ej][c] + 1); refrescar(ej); }));
    document.getElementById("guardar-plan").onclick = async (ev) => {
      const items = lista.filter((e) => estado[e.nombre].activo).map((e) => ({ ejercicio: e.nombre, ...estado[e.nombre], activo: undefined }));
      ev.target.disabled = true;
      try {
        await api(`/api/fisio/pacientes/${id}/plan`, { method: "PUT", body: JSON.stringify({ plan: items }) });
        sinGuardar = false;
        aviso(items.length ? `Plan guardado: ${items.length} ${items.length === 1 ? "ejercicio" : "ejercicios"}` : "Plan vaciado");
        fisioPaciente(id, "plan");
      } catch (e) { aviso(e.message); ev.target.disabled = false; }
    };
    document.getElementById("borrar").onclick = () => hojaBorrarPaciente(id, nombre);
    const mm = document.getElementById("modo-mayor");
    mm.onchange = async () => {
      mm.disabled = true;
      try {
        await api(`/api/fisio/pacientes/${id}/ajustes`, { method: "PUT", body: JSON.stringify({ modo_mayor: mm.checked }) });
        aviso(mm.checked ? `${nombre} verá la app en modo persona mayor` : "Modo persona mayor quitado");
      } catch (e) { mm.checked = !mm.checked; aviso(e.message); }
      mm.disabled = false;
    };
    const activarNota = () => (document.getElementById("nota").onclick = () => hojaNota(id, nombre, nota && nota.texto, (n) => {
      nota = n; document.getElementById("zona-nota").innerHTML = notaHtml(); activarNota();
      aviso(n ? `${nombre} verá tu mensaje al abrir la app` : "Mensaje quitado");
    }));
    activarNota();
    const activarFicha = () => (document.getElementById("ficha").onclick = () => hojaFicha(id, nombre, ficha, (f) => {
      ficha = f; document.getElementById("zona-ficha").innerHTML = fichaHtml(); activarFicha(); aviso("Ficha guardada");
    }));
    if (document.getElementById("ficha")) activarFicha();
    app.querySelectorAll("[data-zona-f]").forEach((c) => (c.onclick = () => {
      const z = c.dataset.zonaF;
      app.querySelectorAll("[data-zona-f]").forEach((x) => x.setAttribute("aria-pressed", x === c));
      app.querySelectorAll("#filas-plan [data-fila]").forEach((f) => (f.hidden = z !== "todos" && f.dataset.zona !== z));
    }));
    const aplicarFase = (proto, fase) => {
      Object.keys(estado).forEach((ej) => (estado[ej].activo = false));
      fase.plan.forEach(([ej, nivel, series, dias]) => estado[ej] && Object.assign(estado[ej], { activo: true, nivel, series, dias_semana: dias }));
      Object.keys(estado).forEach((ej) => {
        app.querySelector(`[data-activo="${CSS.escape(ej)}"]`).checked = estado[ej].activo;
        refrescar(ej);
      });
      app.querySelector('[data-zona-f="todos"]').click();
      cerrarHoja(); aviso(`${proto.nombre} · ${fase.nombre}. Revísalo y pulsa «Guardar plan»`);
    };
    const hojaProtocolo = (proto) => abrirHoja(`<h2>${esc(proto.nombre)}</h2>
      <p class="ayuda" style="margin-top:-6px">${esc(proto.resumen)}</p>
      <ul class="claves-proto">${proto.claves.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>
      ${proto.fases.map((f, i) => `<div class="tarjeta fase-proto">
        <div class="fase-cab"><b>${esc(f.nombre)}</b><button class="btn secundario" data-fase="${i}">Aplicar</button></div>
        <small>${esc(f.cuando)}</small>
        <div class="fase-ejs">${f.plan.map(([ej, nivel, series, dias]) => `<span>${miniatura(ej)}<b>${esc(nombreVisible(ej))}</b>
          <small>${esc(nivel)} · ${series} ${series === 1 ? "serie" : "series"} · ${dias} días/sem</small></span>`).join("")}</div></div>`).join("")}
      <div class="fuentes-proto"><b>${ic("libro", "mini")} En qué se basa</b>${proto.fuentes.map((f) =>
        `<a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.cita)}</a>`).join("")}</div>
      <p class="ayuda">${esc(_aviso_protocolos)}</p>
      <button class="btn fantasma" data-cerrar style="margin-top:8px">Cerrar</button>`, (hoja) => {
      hoja.querySelectorAll("[data-fase]").forEach((b) => (b.onclick = () => aplicarFase(proto, proto.fases[+b.dataset.fase])));
    });
    let _aviso_protocolos = "";
    document.getElementById("plantillas").onclick = async () => {
      let datosP;
      try { datosP = await cargarProtocolos(); } catch (e) { return aviso(e.message); }
      _aviso_protocolos = datosP.aviso;
      abrirHoja(`<h2>Protocolos por lesión</h2>
      <p class="ayuda" style="margin-top:-6px">Basados en guías de práctica clínica. Elige la fase de ${esc(nombre)}, ajústala y pulsa <b>Guardar plan</b>.</p>
      <div class="lista">${datosP.protocolos.map((t, i) => `<button class="item" data-proto="${i}"><span class="emoji">${ic("plan")}</span>
        <span class="txt"><b>${esc(t.nombre)}</b><small>${esc(t.resumen)} · ${t.fases.length} fases</small></span>
        <span class="flecha">${ic("flecha")}</span></button>`).join("")}</div>
      <button class="btn fantasma" data-cerrar style="margin-top:8px">Cancelar</button>`, (hoja) => {
        hoja.querySelectorAll("[data-proto]").forEach((b) => (b.onclick = () => hojaProtocolo(datosP.protocolos[+b.dataset.proto])));
      });
    };
    document.getElementById("invitar").onclick = async (ev) => {
      ev.target.disabled = true;
      try { hojaInvitacion(nombre, await api(`/api/fisio/pacientes/${id}/invitacion`, { method: "POST" })); }
      catch (e) { aviso(e.message); }
      ev.target.disabled = false;
    };
    app.querySelectorAll("[data-tab]").forEach((b) => (b.onclick = () => ir(() => fisioPaciente(id, b.dataset.tab), { reemplazar: true })));
  });
}

function hojaFicha(id, nombre, ficha, alGuardar) {
  abrirHoja(`<h2>Ficha de ${esc(nombre)}</h2>
    <form id="f-ficha" novalidate>
      <div class="campo"><label for="fi-edad">Edad</label><input id="fi-edad" inputmode="numeric" maxlength="3" value="${ficha.edad ?? ""}"></div>
      <div class="campo"><label for="fi-correo">Correo (para entrar en la app)</label><input id="fi-correo" type="email" autocomplete="off" maxlength="120" value="${esc(ficha.correo)}"></div>
      <div class="campo"><label for="fi-notas">Lesión / notas</label><textarea id="fi-notas" rows="6" maxlength="2000">${esc(ficha.notas)}</textarea>
        <small class="ayuda">Solo las ven los fisioterapeutas de tu clínica.</small></div>
      <p class="error" id="fi-err" role="alert"></p>
      <div class="fila-btns"><button class="btn" type="submit">Guardar</button>
        <button class="btn fantasma" type="button" data-cerrar>Cancelar</button></div>
    </form>`, (hoja) => {
    hoja.querySelector("#f-ficha").onsubmit = async (e) => {
      e.preventDefault();
      try {
        const r = await api(`/api/fisio/pacientes/${id}`, { method: "PUT", body: JSON.stringify({
          edad: hoja.querySelector("#fi-edad").value, notas: hoja.querySelector("#fi-notas").value, correo: hoja.querySelector("#fi-correo").value }) });
        cerrarHoja(); alGuardar({ edad: r.edad, notas: r.notas, correo: r.correo || "" });
      } catch (err) { hoja.querySelector("#fi-err").textContent = err.message; }
    };
  });
}

function hojaBorrarPaciente(id, nombre) {
  abrirHoja(`<h2>Borrar a ${esc(nombre)}</h2>
    <p class="privacidad-txt">Se borrarán <b>para siempre</b> su cuenta, sus sesiones, su plan, sus informes y sus vídeos. No se puede deshacer.</p>
    <form id="f-borrar" novalidate>
      <div class="campo"><label for="b-nombre">Escribe <b>${esc(nombre)}</b> para confirmar</label><input id="b-nombre" autocomplete="off"></div>
      <p class="error" id="b-err"></p>
      <div class="fila-btns"><button class="btn peligro" type="submit">Borrar definitivamente</button>
        <button class="btn fantasma" type="button" data-cerrar>Cancelar</button></div>
    </form>`, (hoja) => {
    hoja.querySelector("#f-borrar").onsubmit = async (e) => {
      e.preventDefault();
      try {
        await api(`/api/fisio/pacientes/${id}`, { method: "DELETE", body: JSON.stringify({ confirmacion: hoja.querySelector("#b-nombre").value }) });
        cerrarHoja(); aviso(`${nombre} y todos sus datos se han borrado`); sinGuardar = false; inicio(() => fisioInicio());
      } catch (err) { hoja.querySelector("#b-err").textContent = err.message; }
    };
  });
}

/* El motor escribe el informe en texto («🔹 Dato: valor (Objetivo: < 135 grados)»). Aquí se convierte en datos para las
   tarjetas; lo que no se reconozca sigue estando en el texto completo. */
function leerInforme(texto) {
  const datos = [], notas = [];
  const numero = (t) => parseFloat(String(t).replace(",", "."));
  for (const linea of String(texto || "").split("\n")) {
    const dato = linea.match(/^\s*(?:🔹|-)\s+([^:]+):\s*(.+)$/u);
    if (dato) {
      const [, etiqueta, bruto] = dato;
      const obj = bruto.match(/\(Objetivo:\s*([<>])\s*([\d.,]+)/);
      const valor = bruto.replace(/\s*\(.*\)\s*$/, "").replace(/ ?grados|º/g, "°").replace(/^(✅|❌)\s*/u, "").trim();
      const angulo = /°/.test(valor);
      const errores = /error|insuficiente|perdiendo|desalineaci|sin completar|inestabilidad|hundida/i.test(etiqueta);
      let tono = "";
      if (obj) tono = (obj[1] === "<" ? numero(valor) < numero(obj[2]) : numero(valor) > numero(obj[2])) ? "ok" : "mal";
      else if (errores) tono = numero(valor) > 0 ? "mal" : "ok";
      else if (/^(✅|❌)/u.test(bruto)) tono = bruto.startsWith("✅") ? "ok" : "mal";
      datos.push({ etiqueta: etiqueta.trim(), valor: valor === "SÍ" ? "Sí" : valor === "NO" ? "No" : valor, tono, angulo, errores,
        objetivo: obj ? `${obj[1] === "<" ? "menos" : "más"} de ${numero(obj[2])}°` : "" });
    } else {
      const nota = linea.match(/^\s*(?:\[[^\]]+\]\s*(✅|⚠️|🚨)?|->)\s*(.+)$/u);
      if (nota) notas.push({ ok: nota[1] === "✅", texto: nota[2].replace(/^(Corrección|ALERTA):\s*/i, "") });
    }
  }
  return { datos, notas };
}
function tarjetasSerie(s, informe) {
  const { datos, notas } = leerInforme(informe);
  const t = esPorTiempo(s.ejercicio);
  const tarjeta = (valor, etiqueta, tono = "", pie = "") => `<div class="dato-serie ${tono}"><b>${esc(valor)}</b><span>${esc(etiqueta)}</span>${pie ? `<small>${esc(pie)}</small>` : ""}</div>`;
  const principales = [tarjeta(t ? `${s.repeticiones} s` : `${s.repeticiones} de 10`, t ? "aguantados" : "repeticiones"),
    tarjeta(s.errores, s.errores === 1 ? "error" : "errores", s.errores ? "mal" : "ok"),
    tarjeta(s.dolor == null ? "–" : `${s.dolor}/10`, "dolor", s.dolor == null ? "" : s.dolor >= DOLOR_ALTO ? "mal" : s.dolor >= 4 ? "regular" : "ok"),
    tarjeta(["–", "Fácil", "Bien", "Difícil"][s.esfuerzo || 0], "le resultó")];
  // Las repeticiones ya salen arriba: del informe quedan los ángulos, la velocidad y el desglose de errores
  const resto = datos.filter((d) => !/^(Repeticiones (totales|completadas|válidas)|Tiempo total|Objetivo)/i.test(d.etiqueta));
  return `<div class="datos-serie">${principales.join("")}</div>
    ${resto.length ? `<h3 class="seccion-tit">Lo que midió la cámara</h3><dl class="medidas">${resto.map((d) =>
    `<div class="${d.tono}"><dt>${esc(d.etiqueta)}${d.objetivo ? `<small>Objetivo: ${esc(d.objetivo)}</small>` : ""}</dt><dd>${d.tono && (d.objetivo || d.errores) ? ic(d.tono === "ok" ? "check-circulo" : "alerta", "mini") : ""}${esc(d.valor)}</dd></div>`).join("")}</dl>` : ""}
    ${notas.length ? `<ul class="notas-serie">${notas.map((n) => `<li class="${n.ok ? "ok" : "mal"}">${ic(n.ok ? "check-circulo" : "alerta", "mini")}<span>${esc(n.texto)}</span></li>`).join("")}</ul>` : ""}`;
}
/* Momentos de error: puntos sobre una barra y lista; al tocar, el vídeo salta 2 s antes para ver cómo llega al fallo */
function marcasVideo(marcas) {
  // A veces el consejo de ese instante es un «repetición registrada» o un «perfecto»: no explica el fallo y confunde
  marcas = marcas.map((m) => (/registrad|buena|perfect|\bcorrect[ao]|aguanta/i.test(m.texto || "") ? { ...m, texto: "" } : m));
  const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
  return `<div class="marcas"><div class="marcas-barra" aria-hidden="true"><i></i>${marcas.map((m, i) => `<span data-punto="${i}"></span>`).join("")}</div>
    <p class="ayuda">Toca un error para verlo en el vídeo:</p>
    <div class="chips">${marcas.map((m, i) => `<button type="button" class="chip" data-marca="${i}">${ic("alerta", "mini")} ${mmss(m.t)}${m.texto ? ` · ${esc(m.texto)}` : ""}</button>`).join("")}</div></div>`;
}
function activarMarcas(hoja, marcas) {
  const v = hoja.querySelector(".video-serie"), barra = hoja.querySelector(".marcas-barra");
  const colocar = () => {
    const total = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : marcas[marcas.length - 1].t + 2;
    hoja.querySelectorAll("[data-punto]").forEach((p) => (p.style.left = `${Math.min(100, (100 * marcas[+p.dataset.punto].t) / total)}%`));
    barra.querySelector("i").style.width = `${Math.min(100, (100 * v.currentTime) / total)}%`;
  };
  ["loadedmetadata", "durationchange", "timeupdate"].forEach((e) => v.addEventListener(e, colocar));
  colocar();
  hoja.querySelectorAll("[data-marca], [data-punto]").forEach((b) => (b.onclick = () => {
    v.currentTime = Math.max(0, marcas[+(b.dataset.marca ?? b.dataset.punto)].t - 2);
    v.play().catch(() => { });
    v.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }));
}

async function hojaSerie(id, s) {
  abrirHoja(`<div class="cargando">Buscando informe…</div>`);
  try {
    const q = new URLSearchParams({ paciente_id: id, fecha: s.fecha, ejercicio: s.ejercicio, idx: s.idx, ts: s.ts });
    const r = await api(`/api/fisio/serie?${q}`);
    const urlVideo = r.video ? `/api/fisio/video?ruta=${encodeURIComponent(r.video)}` : null;
    const marcas = urlVideo ? r.marcas || [] : [];
    abrirHoja(`<h2>${esc(nombreVisible(s.ejercicio))} · serie ${s.idx + 1}</h2>
      <p class="ayuda" style="margin-top:-6px">${mayus(fechaCorta(s.ts))} · nivel ${esc(s.nivel)}</p>
      ${urlVideo ? `<video class="video-serie" src="${urlVideo}" controls playsinline preload="metadata"></video>${marcas.length ? marcasVideo(marcas) : ""}`
        : `<p class="ayuda">Esta serie no tiene vídeo.</p>`}
      ${tarjetasSerie(s, r.informe)}
      ${r.informe ? `<details class="informe-completo"><summary>Ver el informe completo en texto</summary><pre class="informe">${esc(r.informe)}</pre></details>` : ""}
      <button class="btn secundario" data-cerrar style="margin-top:14px">Cerrar</button>`, (hoja) => marcas.length && activarMarcas(hoja, marcas));
  } catch (e) { abrirHoja(`<div class="vacio">${esc(e.message)}</div>`); }
}


// ─── Informe PDF ──────────────────────────────────────────────────────────────
function botonPdf(id) {
  return `<a class="btn-icono" href="/api/fisio/pacientes/${id}/informe.pdf"
    target="_blank" rel="noopener" aria-label="Informe PDF" title="Informe PDF">${ic("documento")}</a>`;
}

// ─── Invitación (enlace + QR) ─────────────────────────────────────────────────
async function hojaInvitacion(nombre, inv) {
  const enlace = `${location.origin}/#invitacion=${inv.codigo}`;
  // El QR se pide por POST: el código de la invitación no debe quedar en los registros del servidor
  const qr = window.DEMO ? "/api/fisio/qr.svg" : await fetch("/api/fisio/qr.svg", { method: "POST", body: JSON.stringify({ texto: enlace }),
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + S.token } })
    .then((r) => (r.ok ? r.text() : "")).then((svg) => svg && "data:image/svg+xml," + encodeURIComponent(svg)).catch(() => "");
  const caduca = fechaCorta(inv.caduca, false);
  abrirHoja(`<h2>Invitación para ${esc(nombre)}</h2>
    <p class="privacidad-txt">Que escanee el QR con la cámara del móvil, o mándale el enlace. Entrará en la app y creará su propia contraseña.</p>
    ${qr ? `<img class="qr" src="${qr}" alt="Código QR de la invitación" width="220" height="220">` : ""}
    <input class="enlace-inv" id="inv-enlace" value="${esc(enlace)}" readonly aria-label="Enlace de invitación">
    <p class="ayuda">Válida hasta el ${caduca} y para un solo uso. Si generas otra, esta deja de valer.</p>
    ${inv.acceso ? `<div class="codigo-acceso"><small>Después entrará con su código</small><b>${esc(codigoBonito(inv.acceso))}</b></div>` : ""}
    <div class="fila-btns">
      <button class="btn" id="inv-compartir">${navigator.share ? ic("compartir", "peq") + " Enviar enlace" : ic("copiar", "peq") + " Copiar enlace"}</button>
      <button class="btn fantasma" data-cerrar>Cerrar</button>
    </div>`, (hoja) => {
    hoja.querySelector("#inv-enlace").onclick = (e) => e.target.select();
    hoja.querySelector("#inv-compartir").onclick = async () => {
      const texto = `Hola ${nombre}, este es tu acceso a RehabPose para hacer en casa los ejercicios que te he pautado:`;
      if (navigator.share) { try { await navigator.share({ title: "RehabPose", text: texto, url: enlace }); } catch (_) { } return; }
      try { await navigator.clipboard.writeText(enlace); aviso("Enlace copiado"); }
      catch (_) { hoja.querySelector("#inv-enlace").select(); aviso("Selecciona el enlace y cópialo"); }
    };
  });
}

async function pantallaInvitacion(codigo) {
  pintar(`<div class="cargando">Comprobando invitación…</div>`);
  let inv;
  try { inv = await api(`/api/invitacion/${encodeURIComponent(codigo)}`); }
  catch (e) {
    return pintar(`<main class="pantalla login"><div class="marca"><img src="/static/icono-192.png" alt=""><h1>RehabPose</h1>
      <p>${esc(e.message)}</p></div><button class="btn" id="ir-login">Ir a iniciar sesión</button></main>`,
      () => (document.getElementById("ir-login").onclick = () => inicio(pantallaLogin)));
  }
  pintar(`<main class="pantalla login">
    <div class="marca">
      <img src="/static/icono-192.png" alt="">
      <h1>¡Hola, ${esc(inv.nombre)}!</h1>
      <p>${inv.clinica ? `${esc(inv.clinica)} te ha invitado` : "Tu fisioterapeuta te ha invitado"} a hacer tu rehabilitación en casa con RehabPose.</p>
    </div>
    <form id="f-inv" novalidate>
      ${inv.codigo ? `<div class="codigo-acceso"><small>Tu código para entrar. Apúntalo</small><b>${esc(codigoBonito(inv.codigo))}</b></div>` : ""}
      <div class="campo"><label for="i-u">Tu correo (opcional)</label>
        <input id="i-u" name="username" type="email" autocomplete="username" maxlength="120" placeholder="Para no tener que recordar el código" value="${esc(inv.correo || "")}"></div>
      <div class="campo"><label for="i-p1">Elige una contraseña</label>
        <input id="i-p1" type="password" autocomplete="new-password" placeholder="Mínimo 8 caracteres"></div>
      <div class="campo"><label for="i-p2">Repítela</label>
        <input id="i-p2" type="password" autocomplete="new-password"></div>
      <p class="error" id="i-err"></p>
      <button class="btn" type="submit">Empezar</button>
    </form>
  </main>`, () => {
    document.getElementById("f-inv").onsubmit = async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector("button"); btn.disabled = true;
      try {
        const r = await api(`/api/invitacion/${encodeURIComponent(codigo)}`, {
          method: "POST", body: JSON.stringify({ password: document.getElementById("i-p1").value, password2: document.getElementById("i-p2").value, correo: document.getElementById("i-u").value }),
        });
        S.token = r.token; S.usuario = r; guardar("sesion", r);
        aviso("Contraseña creada. Tu código está en «Mi cuenta».");
        if (!r.consentimiento) inicio(pantallaConsentimiento); else entrar();
      } catch (err) { document.getElementById("i-err").textContent = err.message; btn.disabled = false; }
    };
  });
}

/* Equipo de la clínica: cualquiera lo ve; el responsable invita, da de baja y cambia el nombre */
async function pintarClinica(caja) {
  let c;
  try { c = await api("/api/fisio/clinica"); }
  catch (e) { caja.innerHTML = `<p class="error">${esc(e.message)}</p>`; return; }
  const filas = c.equipo.map((f) => `<div class="fila-equipo">${avatar(f.nombre)}
      <span class="txt"><b>${esc(f.nombre)}${f.id === c.yo ? " (tú)" : ""}</b><small>${esc(f.usuario)}${f.admin ? " · responsable" : ""}</small></span>
      ${c.admin && !f.admin && f.id !== c.yo && f.id != null ? `<button class="btn-icono" data-baja="${f.id}" data-nombre="${esc(f.nombre)}" aria-label="Dar de baja a ${esc(f.nombre)}">${ic("papelera")}</button>` : ""}
    </div>`).join("");
  caja.innerHTML = `
    ${c.admin ? `<form id="f-clinica" class="fila-nombre" novalidate>
        <div class="campo"><label for="cl-nombre">Nombre de la clínica</label><input id="cl-nombre" maxlength="80" value="${esc(c.nombre || "")}"></div>
        <button class="btn secundario" type="submit">${ic("guardar", "peq")} Guardar</button></form>`
      : `<p class="ayuda" style="margin-top:0">${esc(c.nombre || "")}</p>`}
    <div class="equipo">${filas}</div>
    <p class="ayuda">${c.equipo.length} ${c.equipo.length === 1 ? "fisioterapeuta" : "fisioterapeutas"} · ${c.pacientes} ${c.pacientes === 1 ? "paciente" : "pacientes"}. Todos los fisios de la clínica ven a todos sus pacientes.</p>
    ${c.admin ? `<button class="btn secundario" id="invitar-fisio">${ic("usuario-mas", "peq")} Invitar a un fisioterapeuta</button>` : ""}`;
  const f = caja.querySelector("#f-clinica");
  if (f) f.onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api("/api/fisio/clinica", { method: "PUT", body: JSON.stringify({ nombre: caja.querySelector("#cl-nombre").value }) });
      S.usuario.clinica = r.nombre; guardar("sesion", { ...S.usuario, token: S.token }); aviso("Nombre guardado");
    } catch (err) { aviso(err.message); }
  };
  caja.querySelectorAll("[data-baja]").forEach((b) => (b.onclick = async () => {
    if (!confirm(`¿Dar de baja a ${b.dataset.nombre}? Dejará de tener acceso a los pacientes de la clínica en el momento. Sus pacientes se quedan en la clínica.`)) return;
    try { await api(`/api/fisio/clinica/fisios/${b.dataset.baja}`, { method: "DELETE" }); aviso("Dado de baja"); pintarClinica(caja); }
    catch (err) { aviso(err.message); }
  }));
  const inv = caja.querySelector("#invitar-fisio");
  if (inv) inv.onclick = async () => {
    try { hojaInvitacionFisio(c.nombre, await api("/api/fisio/clinica/invitacion", { method: "POST" })); }
    catch (err) { aviso(err.message); }
  };
}

function hojaInvitacionFisio(clinica, inv) {
  const enlace = `${location.origin}/#alta-fisio=${inv.codigo}`;
  abrirHoja(`<h2>Invitar a un fisioterapeuta</h2>
    <p class="privacidad-txt">Mándale este enlace a tu compañero. Al abrirlo creará su usuario y contraseña y entrará en ${esc(clinica || "la clínica")}, con acceso a todos sus pacientes.</p>
    <input class="enlace-inv" id="inv-enlace" value="${esc(enlace)}" readonly aria-label="Enlace de invitación">
    <p class="ayuda">Válido hasta el ${fechaCorta(inv.caduca, false)} y para una sola persona. Envíalo solo a alguien de tu equipo: quien lo abra verá datos de salud.</p>
    <div class="fila-btns">
      <button class="btn" id="inv-compartir">${navigator.share ? ic("compartir", "peq") + " Enviar enlace" : ic("copiar", "peq") + " Copiar enlace"}</button>
      <button class="btn fantasma" data-cerrar>Cerrar</button>
    </div>`, (hoja) => {
    hoja.querySelector("#inv-enlace").onclick = (e) => e.target.select();
    hoja.querySelector("#inv-compartir").onclick = async () => {
      if (navigator.share) { try { await navigator.share({ title: "RehabPose", text: `Te invito al equipo de ${clinica || "la clínica"} en RehabPose:`, url: enlace }); } catch (_) { } return; }
      try { await navigator.clipboard.writeText(enlace); aviso("Enlace copiado"); }
      catch (_) { hoja.querySelector("#inv-enlace").select(); aviso("Selecciona el enlace y cópialo"); }
    };
  });
}

async function pantallaAltaFisio(codigo) {
  pintar(`<div class="cargando">Comprobando invitación…</div>`);
  let inv;
  try { inv = await api(`/api/alta-fisio/${encodeURIComponent(codigo)}`); }
  catch (e) {
    return pintar(`<main class="pantalla login"><div class="marca"><img src="/static/icono-192.png" alt=""><h1>RehabPose</h1>
      <p>${esc(e.message)}</p></div><button class="btn" id="ir-login">Ir a iniciar sesión</button></main>`,
      () => (document.getElementById("ir-login").onclick = () => inicio(pantallaLogin)));
  }
  pintar(`<main class="pantalla login">
    <div class="marca">
      <img src="/static/icono-192.png" alt="">
      <h1>Únete a ${esc(inv.clinica || "tu clínica")}</h1>
      <p>Crea tu acceso de fisioterapeuta para ver a los pacientes de la clínica y pautarles ejercicios.</p>
    </div>
    <form id="f-alta" novalidate>
      <div class="campo"><label for="af-n">Tu nombre</label><input id="af-n" autocomplete="name" maxlength="80" placeholder="Nombre y apellido"></div>
      <div class="campo"><label for="af-u">Usuario</label><input id="af-u" name="username" autocomplete="username" autocapitalize="none" maxlength="40" placeholder="p. ej. ana.garcia"></div>
      <div class="campo"><label for="af-p1">Contraseña</label><input id="af-p1" type="password" autocomplete="new-password" placeholder="Mínimo 8 caracteres"></div>
      <div class="campo"><label for="af-p2">Repítela</label><input id="af-p2" type="password" autocomplete="new-password"></div>
      <p class="error" id="af-err"></p>
      <button class="btn" type="submit">Crear mi acceso</button>
      <p class="ayuda">Tratarás datos de salud de los pacientes de la clínica. Accede solo desde dispositivos con bloqueo de pantalla.</p>
    </form>
  </main>`, () => {
    document.getElementById("f-alta").onsubmit = async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector("button"), v = (id) => document.getElementById(id).value;
      btn.disabled = true;
      try {
        const r = await api(`/api/alta-fisio/${encodeURIComponent(codigo)}`, {
          method: "POST", body: JSON.stringify({ nombre: v("af-n"), usuario: v("af-u"), password: v("af-p1"), password2: v("af-p2") }),
        });
        S.token = r.token; S.usuario = r; guardar("sesion", r);
        aviso("Acceso creado. Bienvenido al equipo.");
        entrar();
      } catch (err) { document.getElementById("af-err").textContent = err.message; btn.disabled = false; }
    };
  });
}

// ─── Resultados del piloto ────────────────────────────────────────────────────
async function fisioMetricas() {
  pintar(`<div class="cargando">Calculando resultados…</div>`);
  let d;
  try { d = await api("/api/fisio/metricas"); } catch (e) { return pintarError(e, fisioMetricas); }
  const r = d.resumen;
  const pct = (v) => (v == null ? "–" : v + "%");
  const barra = (v, clase) => `<div class="barra-h ${clase}"><span style="width:${v ?? 0}%"></span><b>${pct(v)}</b></div>`;
  const filas = d.pacientes.map((p) => `<tr>
      <td><b>${esc(p.nombre)}</b><small>${p.semanas ? `${p.semanas} sem · ${String(p.dias_por_semana).replace(".", ",")} días/sem` : "sin uso"}</small></td>
      <td>${p.series}</td><td>${etiquetaAdherencia(p.adherencia, p.plan_nuevo)}</td>
      <td>${p.mejora == null ? "–" : `<span class="mejora ${p.mejora > 0 ? "sube" : p.mejora < 0 ? "baja" : ""}">${p.mejora > 0 ? "+" : ""}${p.mejora}</span>`}</td>
    </tr>`).join("");
  pintar(`<main class="pantalla">${cabecera("Resultados del piloto")}
    <div class="contenido sin-tabs">
      ${d.clinica ? `<p class="clinica">${ic("clinica", "mini")} ${esc(d.clinica)}</p>` : ""}
      <div class="kpis" style="margin:6px 0 4px">
        <div class="kpi"><b>${r.pacientes_activos}/${r.pacientes}</b><span>pacientes activos (7 días)</span></div>
        <div class="kpi"><b>${pct(r.adherencia_media)}</b><span>adherencia media al plan</span></div>
        <div class="kpi"><b>${r.dias_por_semana == null ? "–" : String(r.dias_por_semana).replace(".", ",")}</b><span>días de entreno por semana</span></div>
      </div>
      <div class="kpis" style="margin:0 0 4px">
        <div class="kpi"><b>${r.series_totales}</b><span>series analizadas</span></div>
        <div class="kpi"><b>${r.series_7d}</b><span>series esta semana</span></div>
        <div class="kpi"><b>${r.pacientes_comparables ? `${r.pacientes_mejoran}/${r.pacientes_comparables}` : "–"}</b><span>mejoran su técnica</span></div>
      </div>
      <h3 class="seccion-tit">Técnica: ejecución correcta</h3>
      <div class="tarjeta">
        ${r.pacientes_comparables ? `<p class="ayuda" style="margin-top:0">Media de los pacientes con 2 semanas de uso o más (${r.pacientes_comparables}).</p>
        <div class="comparativa"><span>1.ª semana</span>${barra(r.correcto_inicio, "antes")}</div>
        <div class="comparativa"><span>Última semana</span>${barra(r.correcto_final, "despues")}</div>`
        : `<p class="ayuda" style="margin:0">Aparecerá cuando algún paciente lleve 2 semanas usando la app.</p>`}
      </div>
      <h3 class="seccion-tit">Por paciente</h3>
      <div class="tarjeta tabla-wrap"><table class="tabla-met">
        <thead><tr><th>Paciente</th><th>Series</th><th>Adher.</th><th title="Puntos de % correcto entre la 1.ª y la última semana">Técnica</th></tr></thead>
        <tbody>${filas || `<tr><td colspan="4">Sin pacientes</td></tr>`}</tbody></table></div>
      <a class="btn secundario" style="margin-top:14px" href="/api/fisio/metricas.csv" download>${ic("descargar", "peq")} Descargar datos (CSV para Excel)</a>
      <p class="ayuda">Úsalo para el informe del piloto. Contiene datos de salud de tus pacientes: guárdalo en un sitio seguro.</p>
    </div></main>`);
}

// ─── Arranque ─────────────────────────────────────────────────────────────────
const sesion = leer("sesion");
const invitacion = (location.hash.match(/^#invitacion=([\w-]+)/) || [])[1];
const altaFisio = (location.hash.match(/^#alta-fisio=([\w-]+)/) || [])[1];
if (invitacion || altaFisio) {
  history.replaceState(null, "", location.pathname);  // el código no se queda en la barra ni en el historial
  inicio(() => (invitacion ? pantallaInvitacion(invitacion) : pantallaAltaFisio(altaFisio)));
} else if (sesion && sesion.token) {
  S.token = sesion.token; S.usuario = sesion;
  // Comprueba que la sesión sigue siendo válida (si ha caducado, api() lleva al login)
  const comprobar = () => sesion.debe_cambiar ? entrar() : api(sesion.rol === "fisio" ? "/api/fisio/pacientes" : "/api/consentimiento")
    .then((r) => (sesion.rol === "paciente" && !r.aceptado ? inicio(pantallaConsentimiento) : entrar()))
    .catch((e) => inicio(() => pintarError(e, comprobar)));
  comprobar();
} else {
  inicio(pantallaLogin);
}

// ─── Versión nueva disponible ─────────────────────────────────────────────────
// sw.js lleva dentro una huella de la app. Cuando cambia, el navegador instala la versión nueva
// en segundo plano y la deja esperando: avisamos y el usuario la activa con un toque.
let swEsperando = null, actualizando = false;
function hayVersionNueva(sw) {
  swEsperando = sw;
  document.querySelectorAll(".cabecera").forEach(ponerBotonActualizar);
  mostrarAvisoVersion();
}
function botonActualizarHtml() {
  return swEsperando ? `<button class="btn-icono btn-actualizar" data-actualizar aria-label="Actualizar la app" title="Hay una versión nueva">${ic("repetir")}<span class="punto"></span></button>` : "";
}
function ponerBotonActualizar(cab) {
  if (!swEsperando || cab.querySelector("[data-actualizar]")) return;
  const titulo = cab.querySelector(":scope > h1, :scope > .marca-mini");
  titulo ? titulo.insertAdjacentHTML("afterend", botonActualizarHtml()) : cab.insertAdjacentHTML("beforeend", botonActualizarHtml());
  cab.querySelector("[data-actualizar]").onclick = actualizarApp;
}
function mostrarAvisoVersion() {
  if (!swEsperando) return;
  // No interrumpir una serie en marcha: se avisa al terminar
  if (limpiezaDirecto) { setTimeout(mostrarAvisoVersion, 4000); return; }
  let el = document.getElementById("aviso-version");
  if (!el) {
    el = document.createElement("div");
    el.id = "aviso-version"; el.className = "aviso-version"; el.setAttribute("role", "status");
    document.body.appendChild(el);
  }
  el.innerHTML = `<span class="icono">${ic("repetir")}</span>
    <span class="txt"><b>Hay una versión nueva</b><small>Actualiza para tener las últimas mejoras.</small></span>
    <button class="btn-mini" data-actualizar-ya>Actualizar</button>
    <button class="btn-icono cerrar" aria-label="Ahora no">${ic("cerrar")}</button>`;
  el.hidden = false;
  el.querySelector("[data-actualizar-ya]").onclick = actualizarApp;
  el.querySelector(".cerrar").onclick = () => { el.hidden = true; };
}
function actualizarApp() {
  if (limpiezaDirecto && !confirm("Se va a parar la serie en marcha. ¿Actualizar ahora?")) return;
  actualizando = true;
  const aviso = document.getElementById("aviso-version");
  if (aviso) aviso.querySelector(".txt").innerHTML = "<b>Actualizando…</b>";
  if (swEsperando) swEsperando.postMessage("actualizar");
  setTimeout(() => location.reload(), 1500);  // por si el navegador no avisa del cambio
}
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (actualizando) location.reload(); });
  navigator.serviceWorker.register("/sw.js").then((reg) => {
    const vigilar = (sw) => sw && sw.addEventListener("statechange", () => {
      if (sw.state === "installed" && navigator.serviceWorker.controller) hayVersionNueva(sw);
    });
    if (reg.waiting && navigator.serviceWorker.controller) hayVersionNueva(reg.waiting);
    vigilar(reg.installing);
    reg.addEventListener("updatefound", () => vigilar(reg.installing));
    // Busca versiones nuevas al volver a la app y cada 15 minutos
    const buscar = () => reg.update().catch(() => { });
    document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && buscar());
    setInterval(buscar, 15 * 60 * 1000);
  }).catch(() => { });
}
