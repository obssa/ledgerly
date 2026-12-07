/*
 * Evenbooks' service worker. It is here so every browser that can install a web app offers to install Evenbooks:
 * some (Samsung Internet, older Chrome and Edge) only do so for a site with a service worker that answers page loads.
 *
 * It keeps nothing: no page, no data, no file is cached, so books are always read live from the server and a new
 * release is seen at once. It answers only when the device is offline and a page is opened, with a short page that
 * says so; everything else goes to the network exactly as without it.
 */
const OFFLINE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Offline · Evenbooks</title>
<style>
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f4f7f5;color:#0e1a17;font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;padding:24px;box-sizing:border-box}
  main{max-width:380px;background:#fff;border:1px solid #dfe6e2;border-radius:16px;padding:28px;text-align:center}
  h1{font-size:20px;margin:0 0 8px}
  p{margin:0 0 20px;color:#4b5b55}
  button{font:inherit;font-weight:700;background:#0c2420;color:#fff;border:0;border-radius:10px;padding:10px 18px;cursor:pointer}
</style></head>
<body><main>
  <h1>You are offline</h1>
  <p>Evenbooks needs an internet connection to open your books. Check your Wi-Fi or mobile data, then try again.</p>
  <button type="button" onclick="location.reload()">Try again</button>
</main></body></html>`;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate" || self.navigator.onLine) return;   // online: the browser loads it as usual
  event.respondWith(new Response(OFFLINE, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } }));
});
