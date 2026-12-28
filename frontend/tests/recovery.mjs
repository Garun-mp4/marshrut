// Isolated demo only. A real SW and HTTP responses, no fixtures.
import assert from "node:assert/strict";
import {chromium} from "playwright";
const base=process.env.MR_BASE;
assert(/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base)&&!base.endsWith(":5173"));
const browser=await chromium.launch();
const ctx=await browser.newContext({viewport:{width:390,height:750}});
ctx.setDefaultTimeout(9000);
async function login(p){
 await p.getByLabel("Выбрать демоаккаунт").selectOption("+70000000007");
 await p.getByText("Получить код",{exact:true}).click();
 await p.getByLabel("Код из СМС").fill((await p.getByText(/Код в симуляторе/).innerText()).slice(-6));
 await p.getByLabel(/PIN/).fill("2718");
 await p.locator("form button").first().click();
}
try{
 let p=await ctx.newPage();
 await ctx.setOffline(true);
 await assert.rejects(p.goto(base+"/app/driver"));
 await ctx.setOffline(false);
 await p.goto(base+"/app/driver");await login(p);
 await p.locator(".ticket").first().waitFor();
 const link=await p.locator(".ticket").nth(4).getAttribute("href");
 await p.goto(base+link);
 await p.locator(".person").first().waitFor();
 await p.evaluate(()=>navigator.serviceWorker.ready);
 const key="trip"+link.split("/").at(-1);
 const pending=async page=>page.evaluate(key=>new Promise((resolve,reject)=>{
  const req=indexedDB.open("marshrut");
  req.onsuccess=()=>{const db=req.result;const read=db.transaction("local").objectStore("local").get(key);
  read.onsuccess=()=>{resolve(read.result?.pending?.map(a=>a.kind));db.close()};read.onerror=reject}
 }),key);
 await ctx.setOffline(true);
 await p.getByText("На посадке",{exact:true}).click();
 await p.getByText(/Не отправлено 1/).first().waitFor();
 await p.close();p=await ctx.newPage();await p.goto(base+link);
 await p.getByText("Сел",{exact:true}).first().click();
 await p.getByText(/Не отправлено 2/).first().waitFor();
 await p.getByText("Принять оплату",{exact:true}).first().click();
 await p.getByText(/Не отправлено 3/).first().waitFor();
 const before=["arrive","board","paid"];
 assert.deepEqual(await pending(p),before);
 await ctx.clearCookies({name:"marshrut"});
 const failed=p.waitForResponse(r=>r.url().endsWith("/sync") && [401,403].includes(r.status()));
 await ctx.setOffline(false);await failed;
 await p.waitForFunction(()=>!document.querySelector(".connection") || document.body.innerText.includes("Войти"));
 await p.getByText(/Нет доступа|Войдите|Войти|Истекло|Сеанс/).first().waitFor();
 console.log("after expiration",await pending(p));
 assert.deepEqual(await pending(p),before);
 await p.reload();await login(p);
 await p.getByText(/Очередь пуста/).first().waitFor();
 const state=await (await p.request.get(base+"/api/v1/trips/"+link.split("/").at(-1)+"/manifest")).json();
 assert.equal(state.people.filter(s=>s.paid&&s.board).length,1);
 console.log("same driver replay verified");
}finally{await browser.close()}
