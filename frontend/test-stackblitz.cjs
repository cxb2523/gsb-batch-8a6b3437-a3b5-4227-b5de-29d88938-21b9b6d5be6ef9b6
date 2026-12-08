// Open in StackBlitz: the chosen project is posted to stackblitz.com/run in a new tab (intercepted here).
const {chromium}=require('playwright');const assert=require('node:assert/strict');
(async()=>{const browser=await chromium.launch({channel:process.env.PW_CHANNEL||'msedge',headless:true});try{
 const context=await browser.newContext({viewport:{width:1440,height:900}}),posts=[];
 await context.route('https://stackblitz.com/run**',async route=>{const r=route.request();posts.push({url:r.url(),body:new URLSearchParams(r.postData()||'')});await route.fulfill({status:200,contentType:'text/html',body:'<title>StackBlitz stub</title>ok'});});
 const p=await context.newPage(),errors=[];await p.addInitScript(()=>{try{localStorage.setItem('sw-tour-seen','1')}catch{}});/* The first-time tour has its own test. */p.on('pageerror',e=>errors.push(e.message));
 await p.goto('http://127.0.0.1:5173/new?example=rounded');await p.locator('.upload-preview').waitFor();
 await p.getByRole('button',{name:'Create project →',exact:true}).click();
 await p.getByRole('status').filter({hasText:'Preview up to date'}).waitFor({timeout:120000});
 for(const [kind,entry,template] of [['vue','src/App.vue','node'],['next','src/app/page.tsx','node'],['html','index.html','html']]){
  await p.getByRole('button',{name:'Export ↓',exact:true}).click();
  await p.getByLabel('Project to open in StackBlitz').selectOption(kind);
  const popup=p.waitForEvent('popup');
  await p.getByRole('button',{name:'Open in StackBlitz ↗',exact:true}).click();
  const tab=await popup;await tab.waitForURL(/stackblitz\.com\/run/,{timeout:60000});
  const post=posts.at(-1);
  assert.equal(post.body.get('project[template]'),template);
  assert.ok(post.body.get('project[files]['+entry+']'),kind+' entry file posted');
  assert.equal(post.body.has('project[files][.stackblitzrc]'),kind!=='html');
  if(kind==='next')assert.equal(JSON.parse(post.body.get('project[files][.stackblitzrc]')).startCommand,'npx next dev --webpack');
  assert.equal(await tab.evaluate(()=>window.opener),null);
  await tab.close();
 }
 // The choice is remembered for next time.
 await p.getByRole('button',{name:'Export ↓',exact:true}).click();
 assert.equal(await p.getByLabel('Project to open in StackBlitz').inputValue(),'html');
 assert.equal(posts.length,3);assert.deepEqual(errors,[]);
 console.log('PASS: StackBlitz for Vue, Next.js and HTML, new tab without opener, remembered choice');
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exit(1)});
