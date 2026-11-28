// Renders the PWA icons from the original iBer 2025 logo (app/img/iber-logo-white.svg) with headless Chrome.
// The logo is placed unchanged, white on the black brand background; nothing is redrawn.
// Usage: node tools/make-icons.cjs [outDir]   (default: app/img/icons; Chrome path: env CHROME)
'use strict';
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const ROOT = path.resolve(__dirname, '..');
const outDir = path.resolve(process.argv[2] || path.join(ROOT, 'app/img/icons'));
const BG = '#0b0b0b';

// size: pixel size of the square; width: logo width as a share of the square.
// Maskable icons keep the logo inside the 80% safe circle: for this 2.02:1 logo that is a width below 0.71.
const ICONS = [
  { file: 'icon-192.png', size: 192, width: 0.8 },
  { file: 'icon-512.png', size: 512, width: 0.8 },
  { file: 'icon-maskable-512.png', size: 512, width: 0.62 },
  { file: 'apple-touch-icon.png', size: 180, width: 0.8 },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function page(svg, size, width) {
  const w = Math.round(size * width);
  return '<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;width:' + size + 'px;height:' +
    size + 'px;background:' + BG + ';overflow:hidden}body{display:flex;align-items:center;justify-content:center}' +
    'svg{width:' + w + 'px;height:auto;display:block}</style></head><body>' + svg + '</body></html>';
}

async function main() {
  const svg = fs.readFileSync(path.join(ROOT, 'app/img/iber-logo-white.svg'), 'utf8');
  fs.mkdirSync(outDir, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'iber-icons-'));
  const port = 9334;
  const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=' + port, '--user-data-dir=' + profile,
    '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
  try {
    let target;
    for (let i = 0; i < 50 && !target; i++) {
      await sleep(200);
      try {
        const list = await (await fetch('http://127.0.0.1:' + port + '/json')).json();
        target = list.find((t) => t.type === 'page');
      } catch (e) { /* not up yet */ }
    }
    if (!target) throw new Error('chrome did not start');
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((r) => ws.addEventListener('open', r));
    let id = 0;
    const pending = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    });
    const send = (method, params = {}) => new Promise((resolve) => {
      const n = ++id;
      pending.set(n, resolve);
      ws.send(JSON.stringify({ id: n, method, params }));
    });
    await send('Page.enable');
    const frame = (await send('Page.getFrameTree')).result.frameTree.frame.id;
    for (const icon of ICONS) {
      await send('Emulation.setDeviceMetricsOverride', { width: icon.size, height: icon.size, deviceScaleFactor: 1, mobile: false });
      await send('Page.setDocumentContent', { frameId: frame, html: page(svg, icon.size, icon.width) });
      await sleep(300);
      const r = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: icon.size, height: icon.size, scale: 1 } });
      fs.writeFileSync(path.join(outDir, icon.file), Buffer.from(r.result.data, 'base64'));
      console.log('icon ' + icon.file + ' ' + icon.size + 'x' + icon.size);
    }
    ws.close();
  } finally {
    chrome.kill();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
