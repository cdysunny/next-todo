import { build,preview } from 'vite';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
process.env.VITE_SUPABASE_URL='https://offline.invalid';
process.env.VITE_SUPABASE_PUBLISHABLE_KEY='sb_publishable_test';
const config={build:{outDir:'node_modules/.cache/offline-test'},logLevel:'error'};
await build(config);
const server = await preview({...config,preview:{host:'127.0.0.1',port:0}});
const browser = await chromium.launch({channel:'chrome'});
try {
  const context = await browser.newContext();
  const url = server.resolvedUrls.local[0];
  const page = await context.newPage();
  const serverUrl = 'https://offline.invalid';
  const rows = [];
  await context.route(serverUrl+'/**',async route=>{
    const req=route.request();
    if (req.url().includes('/auth/')) return route.abort('internetdisconnected');
    if (req.url().includes('rpc/sync_task')) {
      const op = req.postDataJSON();
      rows.push({...op.patch,id:op.task,created_at:new Date().toISOString(),completed_at:null});
      return route.fulfill({json:true});
    }
    return route.fulfill({json:req.url().includes('/tasks?')?rows:[]});
  });
  await page.addInitScript(()=>localStorage.setItem('sb-offline-auth-token',JSON.stringify({
    user:{id:'alice',email:'alice@example.invalid'},access_token:'local-test',refresh_token:'local',expires_at:Math.floor(Date.now()/1000)+3600
  })));
  await page.goto(url);
  await page.locator('#dashboard').waitFor({timeout:4000});
  await page.evaluate(()=>{
    const key='sb-offline-auth-token';
    localStorage.setItem(key,JSON.stringify({...JSON.parse(localStorage.getItem(key)),expires_at:1}));
  });
  await page.evaluate(async()=>{await navigator.serviceWorker.ready});
  await page.close();
  await context.setOffline(true);
  const fresh = await context.newPage();
  const opened = await fresh.goto(url).catch(()=>null);
  assert.ok(opened?.ok(),'断网时新页面必须能加载');
  await fresh.locator('#auth:not(:empty), #dashboard:not([hidden])').first().waitFor({timeout:4000});
  fresh.setDefaultTimeout(6000);
  await fresh.locator('#todo-tab').click();
  await fresh.fill('#quick [name=title]','离线重开');
  await fresh.click('#quick button[type=submit]');
  await fresh.getByText('1 项待同步',{exact:false}).waitFor();
  await fresh.reload();
  await fresh.locator('#todo-tab').click();
  await fresh.locator('#pending-list').getByText('离线重开').waitFor();
  await fresh.evaluate(()=>{
    const key='sb-offline-auth-token';
    localStorage.setItem(key,JSON.stringify({...JSON.parse(localStorage.getItem(key)),expires_at:Math.floor(Date.now()/1000)+3600}));
  });
  await context.setOffline(false);
  await fresh.reload();
  await fresh.getByText('0 项待同步',{exact:false}).waitFor();
  assert.equal(rows.length,1);
  await fresh.evaluate(()=>{
    const key='sb-offline-auth-token';
    localStorage.setItem(key,JSON.stringify({...JSON.parse(localStorage.getItem(key)),user:{id:'bob'}}));
  });
  rows.length=0;
  await fresh.reload();
  await fresh.locator('#todo-tab').click();
  await fresh.getByText('0 项待同步',{exact:false}).waitFor();
  assert.equal(await fresh.locator('#pending-list').getByText('离线重开').count(),0);
  const keys = await fresh.evaluate(async()=> (await Promise.all((await caches.keys()).map(async k=>(await (await caches.open(k)).keys()).map(r=>r.url)))).flat());
  assert.ok(keys.length && keys.every(k=>k.startsWith(url) && !k.includes('?') && !k.includes('/auth/')));
  console.log('PASS offline shell',keys.length);
} finally {await browser.close(); await server.close();}
