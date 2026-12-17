// Service worker mínimo: permite instalar la app en el móvil y abrirla sin conexión
// (muestra la pantalla de inicio). Los datos y el análisis siempre van al servidor.
// VERSION la rellena quien sirve este fichero (servidor_web.py o la demo) con una huella de la app:
// si cambia cualquier fichero, cambia sw.js y la app avisa de que hay una versión nueva.
const VERSION = "54637777b9f5";
const CACHE = "telerehab-" + VERSION;
// El analizador (~35 MB) no cambia con cada versión de la app: va en su propia caché y no se vuelve a descargar.
// Las carpetas de /static/vendor/ llevan la versión en el nombre; al cambiar de versión se sube este número.
const CACHE_ANALIZADOR = "analizador-1";
const ESTATICOS = ["/", "/static/app.css", "/static/app.js", "/static/analisis.js", "/static/serie_movil.js", "/static/icono-192.png", "/static/icono.svg"];

self.addEventListener("install", (e) => {
  // No se activa sola: espera a que el usuario pulse «Actualizar» (salvo la primera instalación)
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ESTATICOS.map((u) => new Request(u, { cache: "reload" })))));
});
self.addEventListener("message", (e) => {
  if (e.data === "actualizar") self.skipWaiting();
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== CACHE_ANALIZADOR).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Red primero (para ver siempre la última versión) y caché como respaldo sin conexión
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")
      || url.pathname.startsWith("/ws/") || url.pathname.startsWith("/videos_explicativos/")
      || url.pathname.startsWith("/demo/series/")) return;
  if (/^\/static\/vendor\/.+\//.test(url.pathname)) {
    e.respondWith(caches.open(CACHE_ANALIZADOR).then(async (c) => {
      const guardado = await c.match(e.request);
      if (guardado) return guardado;
      const r = await fetch(e.request);
      if (r.status === 200) e.waitUntil(c.put(e.request, r.clone()).catch(() => { }));  // sin espacio: se usa igual
      return r;
    }));
    return;
  }
  // no-cache: pregunta al servidor si hay versión nueva en vez de usar la copia de la caché HTTP
  e.respondWith(fetch(e.request, { cache: "no-cache" }).then((r) => {
    if (r.ok) {
      const copia = r.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copia));
    }
    return r;
  }).catch(() => caches.match(e.request)));
});

// Avisos en el móvil (recordatorios del paciente, resumen y alertas del fisio): ver avisos_push.py
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { cuerpo: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.titulo || "RehabPose", {
    body: d.cuerpo || "", icon: "/static/icono-192.png", badge: "/static/icono-aviso.png",
    data: { url: d.url || "/" }, tag: d.titulo || "telerehab",
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "/", self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((ventanas) => {
    const abierta = ventanas.find((v) => v.url.startsWith(self.location.origin));
    return abierta ? abierta.focus() : self.clients.openWindow(url);
  }));
});
