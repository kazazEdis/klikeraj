// Bundle only the current build's assets. Never store user data in the app cache.
const fs = require("fs");
const manifest = JSON.parse(
  fs.readFileSync("build/asset-manifest.json", "utf8"),
);
const urls = [
  "/",
  "/favicon.svg",
  "/manifest.json",
  "/icon-192.png",
  "/icon-512.png",
  ...manifest.entrypoints.map((path) => "/" + path),
];
const revision = require("crypto").createHash("sha256");
for (const url of urls)
  revision.update(
    fs.readFileSync("build" + (url === "/" ? "/index.html" : url)),
  );
fs.writeFileSync(
  "build/sw.js",
  `
const cacheName="klikeraj-${revision.digest("hex").slice(0, 16)}"
const paths=${JSON.stringify(urls)}
self.addEventListener('install',event=>event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(paths))))
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('klikeraj-')&&k!==cacheName).map(k=>caches.delete(k)))).then(()=>self.clients.claim())))
self.addEventListener('fetch',event=>{
const url=new URL(event.request.url)
if(event.request.method!=='GET'||url.origin!==self.location.origin||!paths.includes(url.pathname))return
event.respondWith(caches.open(cacheName).then(cache=>cache.match(url.pathname)).then(response=>response||fetch(event.request)))
})
`,
);
