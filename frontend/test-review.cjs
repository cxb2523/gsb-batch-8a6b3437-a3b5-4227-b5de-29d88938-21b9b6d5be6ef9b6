const {chromium}=require(process.argv[2]||'playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
process.chdir(path.resolve(__dirname,'..'));
fs.mkdirSync('reports',{recursive:true});
// Review queue, floating quick-edit toolbar, "apply to similar" and Code mode in the redesigned editor.
(async()=>{
 const browser=await chromium.launch({channel:process.env.PW_CHANNEL||'msedge',headless:true});
 try{
  const p=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];await p.addInitScript(()=>{try{localStorage.setItem('sw-tour-seen','1')}catch{}});/* The first-time tour has its own test. */
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('https://fonts.googleapis.com/**',route=>route.abort());
  const layout=JSON.parse(fs.readFileSync('frontend/public/examples/pricing.json','utf8'));
  // Mark the two "Choose plan"-style buttons as unsure so they enter the review queue.
  const buttons=layout.elements.filter(e=>e.type==='button');
  assert(buttons.length>=2);
  layout.elements=layout.elements.map(e=>{const {shape_score,...rest}=e;return {...rest,confidence:buttons.includes(e)?.5:.95};});
  const source='data:image/png;base64,'+fs.readFileSync('frontend/public/examples/pricing.png').toString('base64');
  await p.goto('http://127.0.0.1:5173/',{waitUntil:'domcontentloaded'});
  await p.evaluate(project=>new Promise((resolve,reject)=>{const r=indexedDB.open('screenweave-projects',1);r.onupgradeneeded=()=>r.result.createObjectStore('projects',{keyPath:'id'});r.onsuccess=()=>{const tx=r.result.transaction('projects','readwrite');tx.objectStore('projects').put(project);tx.oncomplete=()=>resolve();tx.onerror=reject;};}),
   {id:'review-test',name:'Review regression',source,layout,original:layout,updatedAt:Date.now()});
  await p.goto('http://127.0.0.1:5173/editor/review-test',{waitUntil:'domcontentloaded'});
  const ready=()=>p.getByRole('status').filter({hasText:'Preview up to date'}).waitFor({timeout:60000});
  await ready();
  const frame=p.frameLocator('iframe[title="Reconstructed website"]');

  // Review: the queue size is shown on the tab, number keys pick a type, "apply to similar" covers both.
  const reviewTab=p.getByRole('tab',{name:/Review/});
  assert.match(await reviewTab.innerText(),/2/);
  await reviewTab.click();
  await p.getByRole('radio',{name:/Button/}).waitFor();
  await p.keyboard.press('2');
  assert.equal(await p.getByRole('radio',{name:/Input/}).getAttribute('aria-checked'),'true');
  await p.getByRole('checkbox',{name:/Also apply to 1 similar/}).check();
  await p.getByRole('button',{name:'Confirm and next →',exact:true}).click();
  await p.getByText('All checked',{exact:true}).waitFor();
  await ready();
  assert.equal(await frame.locator('input').count(),2);
  assert.equal(await p.locator('.sw-review-dot').count(),0);
  await p.screenshot({path:'reports/review-done.png'});
  await p.getByRole('button',{name:'Undo',exact:true}).click();await ready();
  assert.equal(await frame.locator('input').count(),0);
  assert.equal(await p.locator('.sw-review-dot').count(),2);

  // Floating toolbar: quick edits and "Same in all" copy a style to the matching button.
  await reviewTab.click();
  await p.getByRole('button',{name:'Accept all 2 as they are',exact:true}).click();
  await p.getByRole('tab',{name:'Design',exact:true}).click();
  const first=buttons[0];
  await p.getByRole('button',{name:`Select button ${first.text}`,exact:true}).click();
  await p.getByRole('toolbar',{name:'Quick edits'}).waitFor();
  await p.getByLabel('Quick corner radius',{exact:true}).fill('2');
  await p.getByRole('button',{name:/^Same in all/}).click();await ready();
  for(const b of buttons){
   const radius=await frame.locator('#'+b.id).evaluate(e=>getComputedStyle(e).borderTopLeftRadius);
   assert.equal(radius,'2px',b.id);
  }
  await p.getByRole('button',{name:'Quick duplicate',exact:true}).click();await ready();
  assert.equal(await frame.getByRole('button',{name:first.text,exact:true}).count(),2);
  await p.keyboard.press('Backspace');await ready();
  assert.equal(await frame.getByRole('button',{name:first.text,exact:true}).count(),1);

  // Code mode shows the generated page and stylesheet.
  await p.getByRole('tab',{name:'Code',exact:true}).click();
  await p.getByText('<!doctype html>',{exact:false}).waitFor();
  await p.getByRole('tab',{name:'styles.css',exact:true}).click();
  await p.getByText('position:absolute',{exact:false}).first().waitFor();
  await p.screenshot({path:'reports/review-code.png'});
  assert.deepEqual(errors,[]);
  console.log('PASS: review queue with keys, apply to similar, undo, accept all, floating toolbar, same-in-all, quick duplicate, Backspace delete, code mode');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
