import { readdirSync, writeFileSync } from "node:fs";
// Keep lazy modules with the exact build that imports them. A tab can still
// run this build after the server has removed its hashed files.
const urls = [
  "/index.html",
  ...readdirSync("dist/assets")
    .filter((x) => !x.startsWith("Landing"))
    .map((x) => "/assets/" + x),
];
writeFileSync(
  "dist/sw.js",
  `
const name="marshrut-${Date.now()}",urls=${JSON.stringify(urls)}
self.oninstall=e=>e.waitUntil(caches.open(name).then(c=>c.addAll(urls)))
self.onactivate=e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('marshrut-')&&k!==name).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))
self.onfetch=e=>{
 const u=new URL(e.request.url)
 if(u.origin!==location.origin||e.request.method!=='GET')return
 if(e.request.mode==='navigate'&&u.pathname.startsWith('/app'))e.respondWith(caches.match('/index.html',{cacheName:name}).then(r=>r||fetch(e.request)))
 else if(urls.includes(u.pathname))e.respondWith(caches.match(u.pathname,{cacheName:name,ignoreVary:true}).then(r=>r||fetch(e.request)))
}
`,
);
