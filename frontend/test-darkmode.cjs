// Dark mode version: page setting, Light/Dark preview, per-layer override, export CSS, persistence.
const {chromium}=require('playwright');const assert=require('node:assert/strict');
(async()=>{const browser=await chromium.launch({channel:process.env.PW_CHANNEL||'msedge',headless:true});try{
 const p=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];await p.addInitScript(()=>{try{localStorage.setItem('sw-tour-seen','1')}catch{}});/* The first-time tour has its own test. */p.on('pageerror',e=>errors.push(e.message));
 await p.goto('http://127.0.0.1:5173/new?example=rounded');await p.locator('.upload-preview').waitFor();
 await p.getByRole('button',{name:'Create project →',exact:true}).click();
 const ready=()=>p.getByRole('status').filter({hasText:'Preview up to date'}).waitFor({timeout:120000});await ready();
 const frame=()=>p.frameLocator('iframe[title="Reconstructed website"]');
 const bodyColour=async()=>frame().locator('body').evaluate(b=>getComputedStyle(b).backgroundColor);
 const light=await bodyColour();
 assert.equal(await p.getByRole('group',{name:'Preview colour scheme'}).count(),0);
 await p.getByLabel('Add a dark mode version').check();await ready();
 await p.getByRole('button',{name:'Dark',exact:true}).waitFor();
 await p.waitForTimeout(400);const dark=await bodyColour();assert.notEqual(dark,light);
 await p.getByRole('button',{name:'Light',exact:true}).click();await p.waitForTimeout(400);assert.equal(await bodyColour(),light);
 await p.getByRole('button',{name:'Dark',exact:true}).click();
 // Override one layer's dark text colour, then return it to automatic.
 await p.locator('.sw-layer').filter({hasText:'Welcome back'}).first().click();
 const picker=p.getByLabel('Dark text colour');await picker.waitFor();
 await picker.fill('#ffcc00');await ready();await p.waitForTimeout(400);
 const heading=frame().getByText('Welcome back',{exact:true});
 assert.equal(await heading.evaluate(h=>getComputedStyle(h).color),'rgb(255, 204, 0)');
 await p.getByRole('button',{name:'Use automatic',exact:true}).click();await ready();await p.waitForTimeout(400);
 assert.notEqual(await heading.evaluate(h=>getComputedStyle(h).color),'rgb(255, 204, 0)');
 // Code mode shows the dark rules; they survive a reload.
 await p.getByRole('tab',{name:'Code',exact:true}).click();await p.getByRole('tab',{name:'styles.css'}).click();
 assert.match(await p.locator('pre code').innerText(),/@media \(prefers-color-scheme: dark\)\{/);
 await p.reload();await ready();
 await p.getByRole('tab',{name:'Design',exact:true}).click();
 assert.equal(await p.getByLabel('Add a dark mode version').isChecked(),true);
 await p.getByLabel('Add a dark mode version').uncheck();await ready();
 assert.equal(await p.getByRole('group',{name:'Preview colour scheme'}).count(),0);
 await p.waitForTimeout(400);assert.equal(await bodyColour(),light);
 assert.deepEqual(errors,[]);
 console.log('PASS: dark mode toggle, light/dark preview, layer override and reset, code view, persistence, turning off');
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exit(1)});
