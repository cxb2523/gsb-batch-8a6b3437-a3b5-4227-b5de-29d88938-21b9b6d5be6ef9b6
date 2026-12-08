// Render exported pages so they can be compared with the original screenshots.
// Usage: node scripts/accuracy/render.cjs /abs/path/to/node_modules/playwright <dir>
// <dir> holds page-NNN.html files and a pages.json list of {name, width, height}.
const {chromium} = require(process.argv[2] || 'playwright');
const fs = require('node:fs'), path = require('node:path');
const dir = path.resolve(process.argv[3]);
(async () => {
  const pages = JSON.parse(fs.readFileSync(path.join(dir, 'pages.json'), 'utf8'));
  const browser = await chromium.launch({channel: process.env.PW_CHANNEL || 'msedge', headless: true});
  try {
    for (const {name, width, height} of pages) {
      const page = await browser.newPage({viewport: {width, height}, deviceScaleFactor: 1});
      // Exports load web fonts from Google; serve the bundled copies instead so this works offline.
      await page.route('https://fonts.googleapis.com/**', route => route.fulfill({status: 200, contentType: 'text/css', body: fs.readFileSync(path.join(dir, 'fonts.css'), 'utf8')}));
      await page.goto('file://' + path.join(dir, name + '.html'));
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({path: path.join(dir, name + '.png'), clip: {x: 0, y: 0, width, height}});
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
