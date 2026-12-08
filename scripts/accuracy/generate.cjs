// Generate labelled screenshots for measuring reconstruction accuracy.
//
// Each page is random but reproducible (seeded). Every element we expect
// ScreenWeave to find carries data-sw="<type>", and its exact box, text and
// style are read back from the browser, so the labels are always correct.
//
// Usage (from the repository root):
//   node scripts/accuracy/generate.cjs /abs/path/to/node_modules/playwright [count] [seed] [outDir]
// Defaults: 40 pages, seed 218, reports/accuracy/dataset. Set PW_CHANNEL=chrome or msedge.
// FONTS=web also uses the bundled web fonts (Inter, Roboto, ...) and medium/semibold weights;
// keep it off to reproduce the original 60-page set.
const {chromium} = require(process.argv[2] || 'playwright');
const fs = require('node:fs'), path = require('node:path');
const COUNT = Number(process.argv[3] || 40), SEED = Number(process.argv[4] || 218);
const OUT = path.resolve(process.argv[5] || 'reports/accuracy/dataset');

function rng(seed) { // mulberry32
  return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

const WORDS = ['Sign in', 'Continue', 'Get started', 'Learn more', 'Save changes', 'Subscribe', 'Try it free', 'Book a demo',
  'Overview', 'Projects', 'Settings', 'Billing', 'Team', 'Reports', 'Messages', 'Upload', 'Download', 'Share', 'Export',
  'Monthly', 'Yearly', 'Starter', 'Pro', 'Business', 'Enterprise', 'Welcome back', 'Create account', 'Forgot password?',
  'Revenue', 'Orders', 'Customers', 'Active users', 'Conversion', 'Weekly summary', 'Latest activity', 'New', 'Popular'];
const SENTENCES = ['Plan your week and keep every task in one place.', 'Invite your team and start collaborating today.',
  'Track orders, refunds and customers at a glance.', 'Everything you need to launch your next idea.',
  'No credit card required. Cancel anytime.', 'Your data stays private and secure on this device.'];
const PLACEHOLDERS = ['Email address', 'Password', 'Full name', 'Search', 'Company', 'Phone number', 'Search projects'];
const WEB = process.env.FONTS === 'web';
const FONT_DIR = path.resolve(__dirname, '../../backend/fonts');
const WEB_FONTS = {Inter: 'inter', Roboto: 'roboto', 'Open Sans': 'open-sans', Montserrat: 'montserrat', Poppins: 'poppins', Lato: 'lato'};
const FONTS = {'sans-serif': "Arial, 'Liberation Sans', sans-serif", serif: "'Times New Roman', 'Liberation Serif', serif", monospace: "'Courier New', 'Liberation Mono', monospace"};
const THEMES = [
  {page: '#ffffff', surface: '#ffffff', ink: '#111827', muted: '#4b5563', line: '#d1d5db', accent: '#2563eb', onAccent: '#ffffff'},
  {page: '#f3f4f6', surface: '#ffffff', ink: '#1f2937', muted: '#6b7280', line: '#e5e7eb', accent: '#16a34a', onAccent: '#ffffff'},
  {page: '#fafaf7', surface: '#ffffff', ink: '#172e30', muted: '#5d6a66', line: '#e2e6df', accent: '#172e30', onAccent: '#f0f7db'},
  {page: '#0f172a', surface: '#1e293b', ink: '#f1f5f9', muted: '#cbd5e1', line: '#334155', accent: '#f59e0b', onAccent: '#111827'},
  {page: '#fff7ed', surface: '#ffffff', ink: '#431407', muted: '#7c2d12', line: '#fed7aa', accent: '#ea580c', onAccent: '#ffffff'},
];

function page(r) {
  const pick = a => a[Math.floor(r() * a.length)], int = (a, b) => a + Math.floor(r() * (b - a + 1));
  const t = pick(THEMES), family = WEB ? pick([...Object.keys(FONTS), ...Object.keys(WEB_FONTS), ...Object.keys(WEB_FONTS)]) : pick(Object.keys(FONTS)), radius = pick([0, 4, 8, 12, 999]);
  const stack = FONTS[family] || `'${family}', Arial, sans-serif`;
  // Web fonts come in four weights (Lato in two); the system fonts only in regular and bold.
  const heavy = () => WEB_FONTS[family] ? pick(family === 'Lato' ? [700] : [500, 600, 700]) : 700;
  const viewport = pick([{width: 1920, height: 1080}, {width: 1280, height: 800}, {width: 1024, height: 700}, {width: 800, height: 600}, {width: 390, height: 844}]);
  // Large screens get small text, the case where OCR downscaling loses words.
  const small = viewport.width >= 1600;
  const narrow = viewport.width < 600;
  // `tag` is the markup a person would choose (h1, h2, h3, p, a or div); it does not change the page.
  const text = (s, size, weight = 400, color = t.ink, tag = 'div') =>
    `<div data-sw="text" data-tag="${tag}" style="font-size:${small ? Math.max(11, Math.round(size * .7)) : size}px;font-weight:${weight};color:${color};white-space:nowrap">${s}</div>`;
  const button = (label, primary = r() < .7) => `<button data-sw="button" style="font:${int(13, 18)}px ${stack};font-weight:${pick([400, heavy()])};padding:${int(8, 14)}px ${int(14, 28)}px;border-radius:${Math.min(radius, 24)}px;border:${primary ? 0 : 1}px solid ${t.line};background:${primary ? t.accent : t.surface};color:${primary ? t.onAccent : t.ink}">${label}</button>`;
  const input = () => `<input data-sw="input" placeholder="${pick(PLACEHOLDERS)}" style="font:${int(14, 16)}px ${stack};padding:${int(10, 14)}px 12px;width:${narrow ? 300 : int(240, 360)}px;border:1px solid ${t.line};border-radius:${Math.min(radius, 12)}px;background:${t.surface};color:${t.ink}">`;
  const card = (inner, faint = r() < .2) => `<div data-sw="container" style="display:flex;flex-direction:column;gap:12px;padding:${int(18, 28)}px;min-height:110px;background:${t.surface};border-radius:${Math.min(radius, 20)}px;${faint ? 'box-shadow:0 1px 4px rgba(0,0,0,.12)' : `border:1px solid ${t.line}`}">${inner}</div>`;
  const photo = (w, h) => `<canvas data-sw="image" data-photo width="${w}" height="${h}" style="width:${w}px;height:${h}px;border-radius:${Math.min(radius, 12)}px"></canvas>`;
  const chip = label => `<span data-sw="container" style="display:inline-block;padding:4px 10px;border-radius:999px;background:${t.line}"><span data-sw="text" style="font-size:12px;color:${t.ink};white-space:nowrap">${label}</span></span>`;

  const sections = [];
  const builders = [
    () => `<nav style="display:flex;gap:${int(16, 32)}px;align-items:center">${text(pick(['Acme', 'Northwind', 'Weavely', 'Lumen']), int(18, 24), heavy())}${narrow ? '' : [1, 2, 3].map(() => text(pick(WORDS), int(13, 15), 400, t.muted, 'a')).join('')}</nav>`,
    () => `<section style="display:flex;flex-direction:column;gap:14px;align-items:flex-start">${text(pick(['Build something useful', 'Work better, together', 'Ship your next idea']), narrow ? int(24, 30) : int(32, 44), heavy(), t.ink, 'h1')}${text(pick(SENTENCES), int(14, 18), 400, t.muted, 'p')}<div style="display:flex;gap:12px">${button(pick(WORDS), true)}${narrow ? '' : button(pick(WORDS), false)}</div></section>`,
    () => card(`${text(pick(['Welcome back', 'Create account', 'Sign in']), int(20, 26), heavy(), t.ink, 'h2')}${input()}${input()}${button(pick(['Sign in', 'Continue', 'Create account']), true)}`),
    () => `<div style="display:flex;gap:16px;flex-wrap:wrap">${Array.from({length: narrow ? 1 : int(2, 3)}, () => card(`${text(pick(['Starter', 'Pro', 'Business', 'Revenue', 'Orders', 'Customers']), int(14, 16), heavy(), t.muted)}${text(pick(['$12', '$49', '1,284', '98%', '$3.2k', '312']), int(26, 36), heavy())}${r() < .5 ? button(pick(['Choose plan', 'View report', 'Upgrade']), r() < .5) : ''}`)).join('')}</div>`,
    () => `<div style="display:flex;gap:16px;align-items:center">${photo(narrow ? 140 : int(180, 300), int(110, 170))}<div style="display:flex;flex-direction:column;gap:8px">${text(pick(['Explore the collection', 'Meet the maker', 'Everyday objects']), int(18, 22), heavy(), t.ink, 'h3')}${text(pick(SENTENCES.slice(0, 4)).slice(0, narrow ? 24 : 60), int(13, 15), 400, t.muted, 'p')}${r() < .5 ? chip(pick(['New', 'Popular', 'Sale'])) : ''}</div></div>`,
    () => `<div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">${input()}${button(pick(['Search', 'Subscribe', 'Go']), true)}</div>`,
    // A wrapped paragraph is one text element, however many lines it takes.
    () => `<p data-sw="text" data-tag="p" style="margin:0;max-width:${narrow ? 340 : int(380, 520)}px;font-size:${small ? int(11, 13) : int(14, 17)}px;line-height:${pick([1.4, 1.5, 1.6])};color:${t.muted}">${pick(SENTENCES)} ${pick(SENTENCES)} ${pick(SENTENCES)}</p>`,
  ];
  const n = narrow ? int(2, 3) : int(2, 4);
  for (let i = 0; i < n; i++) sections.push(pick(builders)());
  const faces = WEB_FONTS[family] ? fs.readdirSync(path.join(FONT_DIR, WEB_FONTS[family])).filter(f => f.endsWith('.woff')).map(f =>
    `@font-face{font-family:'${family}';font-weight:${parseInt(f)};src:url(data:font/woff;base64,${fs.readFileSync(path.join(FONT_DIR, WEB_FONTS[family], f)).toString('base64')}) format('woff')}`).join('') : '';
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${faces}
    *{box-sizing:border-box} body{margin:0;background:${t.page};font-family:${stack};color:${t.ink}}
    main{display:flex;flex-direction:column;gap:${int(24, 40)}px;padding:${narrow ? 20 : int(32, 64)}px;max-width:${viewport.width}px}
    button,input{font-family:inherit} input::placeholder{color:${t.muted};opacity:1}</style></head>
    <body><main>${sections.join('')}</main></body></html>`;
  return {html, viewport, family, theme: THEMES.indexOf(t)};
}

(async () => {
  fs.mkdirSync(OUT, {recursive: true});
  const browser = await chromium.launch({channel: process.env.PW_CHANNEL || 'msedge', headless: true});
  const r = rng(SEED), index = [];
  try {
    for (let i = 0; i < COUNT; i++) {
      const spec = page(r), name = `page-${String(i).padStart(3, '0')}`;
      const p = await browser.newPage({viewport: spec.viewport, deviceScaleFactor: 1});
      await p.setContent(spec.html);
      await p.evaluate(() => document.fonts.ready);
      // Paint photo-like texture into each canvas from the same seeded generator.
      const photoSeed = Math.floor(r() * 1e9);
      await p.evaluate(seed => {
        let s = seed; const next = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
        for (const c of document.querySelectorAll('canvas[data-photo]')) {
          const ctx = c.getContext('2d'), img = ctx.createImageData(c.width, c.height);
          const base = [next() * 255, next() * 255, next() * 255];
          for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
            const k = (y * c.width + x) * 4, wave = 60 * Math.sin(x / 9 + y / 13);
            for (let ch = 0; ch < 3; ch++) img.data[k + ch] = Math.max(0, Math.min(255, base[ch] + wave + (next() - .5) * 90));
            img.data[k + 3] = 255;
          }
          ctx.putImageData(img, 0, 0);
        }
      }, photoSeed);
      const elements = await p.evaluate(() => {
        const hex = c => { const m = c.match(/\d+(\.\d+)?/g); return m ? '#' + m.slice(0, 3).map(v => Math.round(+v).toString(16).padStart(2, '0')).join('') : null; };
        const box = r => ({x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height)});
        return [...document.querySelectorAll('[data-sw]')].map((el, i) => {
          const type = el.dataset.sw, cs = getComputedStyle(el);
          let rect = el.getBoundingClientRect(), text = '';
          if (type === 'text') { // tight box around the glyphs, not the CSS line box
            const range = document.createRange(); range.selectNodeContents(el); rect = range.getBoundingClientRect(); text = el.textContent.trim();
          } else if (type === 'button') text = el.textContent.trim();
          const item = {id: `gt-${i}`, type, ...box(rect), text,
            font_size: parseFloat(cs.fontSize), font_weight: Number(cs.fontWeight),
            color: hex(cs.color), background: hex(cs.backgroundColor)};
          if (type === 'input') item.placeholder = el.placeholder;
          if (type === 'text') item.tag = el.dataset.tag || 'div';
          return item;
        }).filter(e => e.width > 0 && e.height > 0 && e.y < innerHeight && e.x < innerWidth);
      });
      const height = Math.min(spec.viewport.height, Math.max(...elements.map(e => e.y + e.height)) + 40);
      await p.screenshot({path: path.join(OUT, name + '.png'), clip: {x: 0, y: 0, width: spec.viewport.width, height}});
      const truth = {name, viewport: {width: spec.viewport.width, height}, family: spec.family, theme: spec.theme,
        elements: elements.filter(e => e.y + e.height <= height)};
      fs.writeFileSync(path.join(OUT, name + '.json'), JSON.stringify(truth, null, 1));
      index.push({name, elements: truth.elements.length});
      await p.close();
    }
  } finally { await browser.close(); }
  fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({seed: SEED, count: COUNT, pages: index}, null, 1));
  console.log(`Wrote ${COUNT} labelled pages (${index.reduce((s, p) => s + p.elements, 0)} elements) to ${OUT}`);
})().catch(e => { console.error(e); process.exit(1); });
