// First-time tour: shows once, steps, keyboard, skip remembered, replay from the editor and from Help.
const {chromium}=require('playwright');const assert=require('node:assert/strict');
(async()=>{const browser=await chromium.launch({channel:process.env.PW_CHANNEL||'msedge',headless:true});try{
 const p=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.goto('http://127.0.0.1:5173/new?example=rounded');await p.locator('.upload-preview').waitFor();
 await p.getByRole('button',{name:'Create project →',exact:true}).click();
 const tour=p.getByRole('dialog',{name:'Edit right on the page'});await tour.waitFor({timeout:120000});
 const title=()=>p.locator('#sw-tour-title').innerText();
 assert.equal(await p.locator('.sw-tour-count').innerText(),'1 of 4');
 // Next is focused; the spotlight sits on the canvas.
 assert.equal(await p.evaluate(()=>document.activeElement?.textContent),'Next');
 const spot=await p.locator('.sw-tour-spot').boundingBox(),canvas=await p.locator('.sw-artboard').boundingBox();
 assert.ok(Math.abs(spot.x-(canvas.x-6))<2&&Math.abs(spot.width-(canvas.width+12))<2,'spotlight around the canvas');
 await p.keyboard.press('Enter');assert.equal(await title(),'Check the unsure parts');
 await p.keyboard.press('ArrowRight');assert.equal(await title(),'Take the code with you');
 await p.getByRole('button',{name:'Back',exact:true}).click();assert.equal(await title(),'Check the unsure parts');
 await p.getByRole('button',{name:'Next',exact:true}).click();await p.getByRole('button',{name:'Next',exact:true}).click();
 assert.equal(await title(),'Need it again?');
 await p.getByRole('button',{name:'Done',exact:true}).click();assert.equal(await p.locator('.sw-tour').count(),0);
 // Not shown again after reload.
 await p.reload();await p.getByRole('status').filter({hasText:'Preview up to date'}).waitFor({timeout:120000});await p.waitForTimeout(500);
 assert.equal(await p.locator('.sw-tour').count(),0);
 // The ? button replays it; Escape skips and is remembered.
 await p.getByRole('button',{name:'Show the editor tour'}).click();await tour.waitFor();
 await p.keyboard.press('Escape');assert.equal(await p.locator('.sw-tour').count(),0);
 assert.equal(await p.evaluate(()=>localStorage.getItem('sw-tour-seen')),'1');
 // Help can bring it back for the next project opened.
 await p.goto('http://127.0.0.1:5173/help');await p.getByRole('button',{name:'Replay the editor tour'}).click();
 await p.getByRole('status').filter({hasText:'next time you open a project'}).waitFor();
 assert.equal(await p.evaluate(()=>localStorage.getItem('sw-tour-seen')),null);
 await p.goto('http://127.0.0.1:5173/projects');await p.locator('a[href^="/editor/"]').first().click();
 await tour.waitFor({timeout:120000});await p.getByRole('button',{name:'Skip tour'}).click();
 // Phones: the card stays on screen.
 await p.setViewportSize({width:390,height:780});await p.getByRole('button',{name:'Show the editor tour'}).click();
 const card=await p.locator('.sw-tour-card').boundingBox();assert.ok(card.x>=0&&card.x+card.width<=390&&card.y+card.height<=780);
 await p.getByRole('button',{name:'Skip tour'}).click();
 assert.deepEqual(errors,[]);
 console.log('PASS: tour on first open, steps, keyboard, done remembered, replay button, Escape, Help reset, mobile');
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exit(1)});
