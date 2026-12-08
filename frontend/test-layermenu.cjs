// Right-click a layer: menu from canvas and layer list, keyboard use, Detect again with preview, undo.
const {chromium}=require('playwright');const assert=require('node:assert/strict');
(async()=>{const browser=await chromium.launch({channel:process.env.PW_CHANNEL||'msedge',headless:true});try{
 const p=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];await p.addInitScript(()=>{try{localStorage.setItem('sw-tour-seen','1')}catch{}});/* The first-time tour has its own test. */p.on('pageerror',e=>errors.push(e.message));
 await p.goto('http://127.0.0.1:5173/new?example=rounded');await p.locator('.upload-preview').waitFor();
 await p.getByRole('button',{name:'Create project →',exact:true}).click();
 const ready=()=>p.getByRole('status').filter({hasText:'Preview up to date'}).waitFor({timeout:120000});await ready();
 const layers=()=>p.locator('.sw-layer').count();const before=await layers();
 // Canvas: right-click opens the menu for that layer; Escape closes it and gives focus back.
 const hit=p.getByRole('button',{name:'Select button Sign in'});
 await hit.click({button:'right'});
 const menu=p.getByRole('menu');await menu.waitFor();
 assert.match(await menu.getAttribute('aria-label'),/Sign in/);
 assert.equal(await p.evaluate(()=>document.activeElement?.getAttribute('role')),'menuitem');
 await p.keyboard.press('Escape');assert.equal(await menu.count(),0);
 assert.equal(await p.evaluate(()=>document.activeElement?.getAttribute('aria-label')),'Select button Sign in');
 assert.ok(await p.locator('.element-hit.selected').count()===1,'Escape closes the menu but keeps the selection');
 // Layer list with the keyboard: Shift+F10, arrow to Duplicate, Enter.
 const row=p.locator('.sw-layer').filter({hasText:'Sign in'}).first();await row.focus();await p.keyboard.press('Shift+F10');
 await menu.waitFor();await p.keyboard.press('ArrowDown');await p.keyboard.press('Enter');await ready();
 assert.equal(await layers(),before+1);
 // A click outside closes without acting.
 await row.click({button:'right'});await menu.waitFor();await p.mouse.click(700,820);assert.equal(await menu.count(),0);
 // Delete from the menu, then undo.
 await p.locator('.sw-layer').filter({hasText:'Sign in'}).last().click({button:'right'});
 await p.getByRole('menuitem',{name:/Delete/}).click();await ready();assert.equal(await layers(),before);
 // Detect again: the region tool opens around the layer, detects straight away and previews.
 await hit.click({button:'right'});await p.getByRole('menuitem',{name:/Detect again/}).click();
 const x=Number(await p.getByLabel('Region x').inputValue()),w=Number(await p.getByLabel('Region width').inputValue());
 assert.ok(x>0&&w>100,'region placed around the button');
 await p.getByRole('button',{name:'Apply region'}).waitFor({timeout:120000});
 assert.equal(await p.locator('.sw-float').count(),0,'quick toolbar hidden during preview');
 await p.getByRole('button',{name:'Apply region'}).click();await ready();
 assert.ok(await p.getByRole('button',{name:/Select button Sign in/}).count()>=1,'button detected again');
 const after=await layers();
 await p.getByRole('button',{name:'Undo',exact:true}).click();await ready();
 assert.equal(await layers(),before);
 assert.ok(after>=before);
 assert.deepEqual(errors,[]);
 console.log('PASS: right-click menu on canvas and layers, keyboard, outside click, duplicate, delete, detect again with preview, undo');
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exit(1)});
