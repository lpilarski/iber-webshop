// PWA files: manifest, icons and the service worker's offline list. Run: node --test test/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const APP = path.resolve(__dirname, '../app');
const manifest = JSON.parse(fs.readFileSync(path.join(APP, 'manifest.webmanifest'), 'utf8'));
const html = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');

// width and height from the PNG header (IHDR)
function pngSize(file) {
  const b = fs.readFileSync(file);
  assert.equal(b.toString('hex', 0, 8), '89504e470d0a1a0a', file + ' is not a PNG');
  return b.readUInt32BE(16) + 'x' + b.readUInt32BE(20);
}

// runs sw.js with a stub `self` and returns its top-level vars (CACHE_NAME, SHELL) and the listeners
function loadServiceWorker() {
  const events = [];
  const ctx = { self: { addEventListener: (name) => events.push(name), location: { origin: 'http://x' } } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(APP, 'sw.js'), 'utf8'), ctx);
  // copy out of the vm realm, so deepStrictEqual compares plain arrays
  return { CACHE_NAME: ctx.CACHE_NAME, SHELL: [...ctx.SHELL], events };
}

function listFiles(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? listFiles(full, base) : [path.relative(base, full).split(path.sep).join('/')];
  });
}

test('manifest makes the app installable, in German, on the black brand colour', () => {
  assert.equal(manifest.name, 'iBer Eyewear');
  assert.equal(manifest.short_name, 'iBer');
  assert.equal(manifest.lang, 'de');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, './#/start');
  assert.equal(manifest.scope, './');
  assert.equal(manifest.background_color, '#0b0b0b');
  assert.equal(manifest.theme_color, '#0b0b0b');
  assert.match(html, /<meta name="theme-color" content="#0b0b0b">/);
});

test('manifest icons exist with the declared size, incl. 192, 512 and a maskable one', () => {
  for (const icon of manifest.icons) {
    assert.equal(icon.type, 'image/png');
    assert.equal(pngSize(path.join(APP, icon.src)), icon.sizes, icon.src);
  }
  const any = manifest.icons.filter((i) => i.purpose === 'any').map((i) => i.sizes);
  assert.deepEqual(any.sort(), ['192x192', '512x512']);
  assert.equal(manifest.icons.filter((i) => i.purpose === 'maskable').length, 1);
  assert.equal(pngSize(path.join(APP, 'img/icons/apple-touch-icon.png')), '180x180');
});

test('index.html links the manifest and the icons', () => {
  for (const href of ['manifest.webmanifest', 'img/icons/icon-192.png', 'img/icons/apple-touch-icon.png']) {
    assert.ok(html.includes('href="' + href + '"'), href);
    assert.ok(fs.existsSync(path.join(APP, href)), href);
  }
});

test('service worker caches every app file (except itself and the product photos) and nothing that is missing', () => {
  const sw = loadServiceWorker();
  assert.match(sw.CACHE_NAME, /^iber-shell-v\d+$/);
  assert.deepEqual(sw.events.sort(), ['activate', 'fetch', 'install']);
  const files = sw.SHELL.filter((p) => p !== './');
  assert.equal(new Set(files).size, files.length, 'duplicates in SHELL');
  // product photos (MOLOKA-5): fetched and cached when shown, not on install - hundreds of them in a real catalogue
  const photos = listFiles(APP).filter((f) => f.startsWith('img/products/'));
  assert.ok(photos.length > 0 && photos.every((f) => f.endsWith('.jpg')), 'product photos are JPEGs in img/products/');
  assert.deepEqual(files.slice().sort(), listFiles(APP).filter((f) => f !== 'sw.js' && !f.startsWith('img/products/')).sort());
});

test('service worker is registered only over http(s)', () => {
  const app = fs.readFileSync(path.join(APP, 'js/app.js'), 'utf8');
  assert.match(app, /\/\^https\?:\$\/\.test\(location\.protocol\)/);
  assert.match(app, /navigator\.serviceWorker\.register\('sw\.js'\)/);
});

test('index.html loads css/js as file?v=<N> with N = the CACHE_NAME number, so an update never mixes versions', () => {
  const n = loadServiceWorker().CACHE_NAME.replace('iber-shell-v', '');
  const refs = [...html.matchAll(/(?:href|src)="((?:css|js)\/[^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(refs, ['css/app.css', 'js/moloka.js', 'js/success.js', 'js/bergman.js', 'js/bergmansun.js', 'js/data.js', 'js/store.js', 'js/frames.js',
    'js/app.js'].map((f) => f + '?v=' + n));
  for (const r of refs) assert.ok(fs.existsSync(path.join(APP, r.split('?')[0])), r);
});

// D41: the server lets only the files named in tools/htaccess-public.txt open without the password; Chrome builds the
// installed app on a Google server without a login, so a manifest or icon outside that list gets a white-framed icon
test('manifest and every icon it or index.html names open without login (tools/htaccess-public.txt), nothing else in app/ does', () => {
  const { publicPattern, publicFiles, PRIVATE_PROBE } = require('../tools/deploy.cjs');
  const pattern = publicPattern();
  const links = [...html.matchAll(/<link rel="(?:manifest|icon|apple-touch-icon)"[^>]*\shref="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(links, ['manifest.webmanifest', 'img/icons/icon-192.png', 'img/icons/apple-touch-icon.png']);
  const named = [...new Set([...links, ...manifest.icons.map((i) => i.src)])].sort();
  for (const rel of named) assert.match(path.posix.basename(rel), pattern, rel + ': add its name to tools/htaccess-public.txt and the server .htaccess');
  // FilesMatch tests only the name, in every folder: no other app file (a product photo, a page) may share one of these names
  assert.deepEqual(publicFiles(listFiles(APP)).sort(), named);
  assert.ok(fs.existsSync(path.join(APP, PRIVATE_PROBE)) && !pattern.test(path.posix.basename(PRIVATE_PROBE)), PRIVATE_PROBE + ' stays private');
});
