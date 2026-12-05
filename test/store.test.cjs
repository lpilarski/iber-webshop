// Unit tests for the prototype's pure logic and demo data. Run: node --test test/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../app/js/store.js');
const D = require('../app/js/data.js');
const F = require('../app/js/frames.js');

test('prices are visible only with a signed-in customer', () => {
  assert.equal(S.canSeePrices(null), false);
  assert.equal(S.canSeePrices({}), false);
  assert.equal(S.canSeePrices({ customerNo: '' }), false);
  assert.equal(S.canSeePrices({ customerNo: '10042' }), true);
});

test('formatEUR uses German format', () => {
  assert.equal(S.formatEUR(1234.5).replace(/\s/g, ' '), '1.234,50 €');
  assert.equal(S.formatDate('2026-11-06'), '06.11.2026');
});

test('cartAdd merges the same model and colour, keeps other colours apart', () => {
  let cart = S.cartAdd([], { productId: 'mk-101', color: 'havana', qty: 2 });
  cart = S.cartAdd(cart, { productId: 'mk-101', color: 'havana', qty: 1 });
  cart = S.cartAdd(cart, { productId: 'mk-101', color: 'black' });
  assert.deepEqual(cart, [
    { productId: 'mk-101', color: 'havana', qty: 3 },
    { productId: 'mk-101', color: 'black', qty: 1 }
  ]);
});

test('cartAdd does not mutate the input cart', () => {
  const cart = [{ productId: 'mk-101', color: 'havana', qty: 1 }];
  S.cartAdd(cart, { productId: 'mk-101', color: 'havana', qty: 1 });
  assert.equal(cart[0].qty, 1);
});

test('cartSetQty changes a line and removes it at 0', () => {
  const cart = [
    { productId: 'mk-101', color: 'havana', qty: 3 },
    { productId: 'bg-301', color: 'gold', qty: 1 }
  ];
  assert.equal(S.cartSetQty(cart, 'mk-101', 'havana', 5)[0].qty, 5);
  assert.deepEqual(S.cartSetQty(cart, 'bg-301', 'gold', 0), [cart[0]]);
});

test('cartTotal sums in cents and ignores unknown products', () => {
  const products = [{ id: 'a', price: 0.1 }, { id: 'b', price: 0.2 }];
  const cart = [
    { productId: 'a', color: 'x', qty: 1 },
    { productId: 'b', color: 'x', qty: 1 },
    { productId: 'gone', color: 'x', qty: 4 }
  ];
  assert.equal(S.cartTotal(cart, products), 0.3);
  assert.equal(S.cartCount(cart), 6);
});

test('D4: only known lines in a colour not "out" are orderable; the cart keeps the rest', () => {
  const products = [
    { id: 'a', price: 10, colors: [{ key: 'x', stock: 'in' }, { key: 'y', stock: 'out' }, { key: 'z', stock: 'low' }] }
  ];
  const cart = [
    { productId: 'a', color: 'x', qty: 2 },
    { productId: 'a', color: 'y', qty: 1 },
    { productId: 'a', color: 'z', qty: 1 },
    { productId: 'a', color: 'gone', qty: 3 },
    { productId: 'mk-101', color: 'x', qty: 4 }
  ];
  const ok = S.orderableLines(cart, products);
  assert.deepEqual(ok, [cart[0], cart[2]]);
  assert.ok(ok[0] === cart[0], 'the same line objects (app.js removes the ordered ones by identity)');
  assert.equal(S.cartTotal(ok, products), 30);
  assert.equal(cart.length, 5, 'input untouched');
});

test('D4: orders on the same date - the one placed later comes first, everywhere', () => {
  const orders = [
    { id: 'o1', date: '2026-11-06', items: [{ productId: 'a', color: 'x', qty: 1 }] },
    { id: 'o0', date: '2026-10-01', items: [{ productId: 'a', color: 'x', qty: 9 }] },
    { id: 'o2', date: '2026-11-06', items: [{ productId: 'a', color: 'x', qty: 2 }] }
  ];
  assert.deepEqual(S.ordersNewestFirst(orders).map((o) => o.id), ['o2', 'o1', 'o0']);
  assert.deepEqual(S.ordersNewestFirst(orders.slice().reverse()).map((o) => o.id), ['o1', 'o2', 'o0']);
  assert.equal(S.reorderCandidates(orders)[0].lastQty, 2);
  assert.equal(S.lastOrderOf(orders, 'a').qty, 2);
  assert.equal(orders[0].id, 'o1', 'input untouched');
});

test('D4: app.js sends only orderable lines, checked again on the click, and sorts orders through the store', () => {
  const app = require('node:fs').readFileSync(require('node:path').resolve(__dirname, '../app/js/app.js'), 'utf8');
  const checkout = app.slice(app.indexOf("if (e.target.closest('#checkout'))"));
  assert.match(checkout, /^[^]*?var items = S\.orderableLines\(state\.cart, D\.PRODUCTS\);[^]*?items: items,/);
  assert.doesNotMatch(checkout.slice(0, 900), /items: state\.cart/);
  assert.doesNotMatch(app, /\.sort\(function \(a, b\) \{ return a\.date/);
});

test('D19c: saved items no longer in the catalogue are dropped once on load, with a notice', () => {
  const products = [{ id: 'a', colors: [{ key: 'x' }] }, { id: 'b', colors: [{ key: 'y' }] }];
  const cart = [
    { productId: 'a', color: 'x', qty: 1 },
    { productId: 'mk-101', color: 'havana', qty: 2 },
    { productId: 'b', color: 'gone', qty: 1 }
  ];
  assert.deepEqual(S.knownLines(cart, products), [cart[0]]);
  assert.deepEqual(S.knownFavs(['mk-102', 'b', 'a'], products), ['b', 'a']);
  assert.equal(S.droppedNotice(0), '');
  assert.equal(S.droppedNotice(1), '1 gemerkter Artikel ist nicht mehr im Sortiment und wurde entfernt.');
  assert.equal(S.droppedNotice(3), '3 gemerkte Artikel sind nicht mehr im Sortiment und wurden entfernt.');
  // the old demo ids are really gone from the catalogue (what MOLOKA-5 left in older carts)
  assert.deepEqual(S.knownFavs(['mk-101', 'mk-105'], D.PRODUCTS), []);
  const app = require('node:fs').readFileSync(require('node:path').resolve(__dirname, '../app/js/app.js'), 'utf8');
  const load = app.indexOf('var keptCart = S.knownLines(state.cart, D.PRODUCTS);');
  assert.ok(load > 0 && load < app.indexOf('updateBadges();\n  route();'), 'pruned before the first badge and route');
  assert.match(app, /toast\(S\.droppedNotice\(dropped\), 5000\)/);
});

test('toggleFav adds and removes', () => {
  assert.deepEqual(S.toggleFav([], 'x'), ['x']);
  assert.deepEqual(S.toggleFav(['x', 'y'], 'x'), ['y']);
});

test('reorderCandidates: newest order first, one line per model+colour, counts repeats', () => {
  const orders = [
    { id: 'o1', date: '2026-10-14', items: [{ productId: 'a', color: 'x', qty: 2 }, { productId: 'b', color: 'x', qty: 1 }] },
    { id: 'o2', date: '2026-11-06', items: [{ productId: 'a', color: 'x', qty: 5 }] }
  ];
  const c = S.reorderCandidates(orders);
  assert.equal(c.length, 2);
  assert.deepEqual(c[0], { productId: 'a', color: 'x', lastQty: 5, lastDate: '2026-11-06', timesOrdered: 2 });
  assert.equal(c[1].productId, 'b');
  assert.equal(S.lastOrderOf(orders, 'a').date, '2026-11-06');
  assert.equal(S.lastOrderOf(orders, 'zzz'), null);
});

test('filterProducts by collection, new and query', () => {
  const moloka = S.filterProducts(D.PRODUCTS, 'moloka', '', false);
  assert.ok(moloka.length > 0 && moloka.every((p) => p.collection === 'moloka'));
  assert.ok(S.filterProducts(D.PRODUCTS, null, '', true).every((p) => p.isNew));
  // SUCCESS-3: YS 5884 (moonlight.pl page 9) is the one titanium frame outside NCE
  assert.deepEqual(S.filterProducts(D.PRODUCTS, null, '  titan ', false).filter((p) => p.collection !== 'nce').map((p) => p.id), ['ys-5884']);
  assert.equal(S.filterProducts(D.PRODUCTS, null, 'gibt es nicht', false).length, 0);
});

test('demo data: the five collections, consistent products and seed orders', () => {
  assert.deepEqual(D.COLLECTIONS.map((c) => c.name), ['Moloka', 'Success', 'Bergman', 'Trunique', 'NCE']);
  const ids = new Set();
  for (const p of D.PRODUCTS) {
    assert.ok(!ids.has(p.id), 'duplicate id ' + p.id);
    ids.add(p.id);
    assert.ok(D.COLLECTIONS.some((c) => c.id === p.collection), p.id + ' collection');
    // a drawn shape, or none for a real model whose every colour has photos (the drawing is never shown)
    if (p.shape === null) assert.ok(p.colors.every((c) => c.photos && c.photos.length), p.id + ' without shape needs photos');
    else assert.ok(F.SHAPES.includes(p.shape), p.id + ' shape');
    assert.ok(p.price > 0);
    for (const c of p.colors) assert.ok(['in', 'low', 'out'].includes(c.stock), p.id + ' stock');
  }
  for (const c of D.COLLECTIONS) assert.ok(D.PRODUCTS.some((p) => p.collection === c.id), c.id + ' has products');
  for (const o of D.SEED_ORDERS) {
    for (const i of o.items) {
      const p = S.findProduct(D.PRODUCTS, i.productId);
      assert.ok(p && S.findColor(p, i.color), o.id + ' ' + i.productId + ' ' + i.color);
    }
  }
});

test('frameSvg draws both lenses in the given colour', () => {
  const svg = F.frameSvg('cateye', '#123456', { sun: true });
  assert.match(svg, /^<svg/);
  assert.equal((svg.match(/stroke="#123456"/g) || []).length, 2);
  assert.match(svg, /scale\(-1 1\)/);
});

test('collection logos: the file exists in app/ and width/height match the PNG or SVG (no layout jump in the hero)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const withLogo = D.COLLECTIONS.filter((c) => c.logo);
  assert.deepEqual(withLogo.map((c) => c.id), ['moloka', 'success', 'bergman', 'trunique', 'nce']);
  for (const c of withLogo) {
    const buf = fs.readFileSync(path.join(__dirname, '..', 'app', c.logo.src));
    if (c.logo.src.endsWith('.png')) {
      assert.equal(buf.toString('latin1', 1, 4), 'PNG', c.id + ' logo is a PNG');
      assert.equal(buf.readUInt32BE(16), c.logo.width, c.id + ' width');
      assert.equal(buf.readUInt32BE(20), c.logo.height, c.id + ' height');
    } else {
      // SVG: width/height only carry the aspect ratio of the viewBox (within 0.1 %)
      assert.ok(c.logo.src.endsWith('.svg'), c.id + ' logo is a PNG or SVG');
      const vb = /^<svg [^>]*viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(buf.toString('utf8'));
      assert.ok(vb, c.id + ' logo has a viewBox');
      const ratio = (c.logo.width / c.logo.height) / (vb[1] / vb[2]);
      assert.ok(Math.abs(ratio - 1) < 0.001, c.id + ' width/height ratio = viewBox ratio');
    }
  }
});

test('Success logo (D17a/b): a light copy in the SHELL - at most 3x the widest logo box (360 css px), well under 200 KB', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const file = path.join(__dirname, '..', 'app', 'img', 'success-logo.png');
  const buf = fs.readFileSync(file);
  assert.ok(buf.readUInt32BE(16) <= 1100, 'width about 3 x 360: ' + buf.readUInt32BE(16));
  assert.ok(buf.length < 200 * 1024, 'size ' + buf.length + ' B (was 1 039 007 B)');
});

test('Bergman logo: black artwork only (one path, black fill), so it needs the light hero', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const svg = fs.readFileSync(path.join(__dirname, '..', 'app', 'img', 'bergman-logo.svg'), 'utf8');
  assert.equal((svg.match(/<path /g) || []).length, 1);
  assert.deepEqual(svg.match(/fill="[^"]*"/g), ['fill="#000"']);
  assert.doesNotMatch(svg, /<(image|script|style)/);
});

test('NCE and Trunique logos: vector paths from the PDFs only, in the PDF colours (dark / red on the light hero)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'app', 'img', f), 'utf8');
  const colours = (svg) => [...new Set(svg.match(/(fill|stroke)="#[0-9a-f]{6}"/g))].sort();
  const nce = read('nce-logo.svg');
  const trunique = read('trunique-logo.svg');
  assert.deepEqual(colours(nce), ['fill="#231f20"', 'fill="#bcbec0"', 'fill="#ed1c24"', 'stroke="#231f20"']);
  assert.deepEqual(colours(trunique), ['fill="#000000"']);
  for (const svg of [nce, trunique]) assert.doesNotMatch(svg, /<(image|script|style|text)/);
});

test('collection tones: light flag matches a light tone (dark text), every collection with a logo is on white', () => {
  const luminance = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  };
  for (const c of D.COLLECTIONS.filter((x) => x.logo)) {
    const id = c.id;
    assert.equal(c.tone, '#ffffff', id);
    assert.equal(c.light, true, id);
  }
  for (const c of D.COLLECTIONS) {
    assert.match(c.tone, /^#[0-9a-f]{6}$/, c.id + ' tone is #rrggbb');
    if (c.light) assert.ok(luminance(c.tone) > 0.7, c.id + ' is light, its tone must be light');
    else assert.ok(luminance(c.tone) < 0.4, c.id + ' has white text, its tone must be dark');
  }
});

test('product photos: real Moloka models (MR09 first, MM2629 colours C1-C6) have photos in app/ as JPEGs, sizes are optional', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  assert.equal(D.PRODUCTS[0].id, 'mr-09');
  assert.equal(S.filterProducts(D.PRODUCTS, 'moloka', '', false)[0].id, 'mr-09');
  assert.equal(S.filterProducts(D.PRODUCTS, null, '', true)[0].id, 'mr-09');
  const withPhotos = [];
  for (const p of D.PRODUCTS) {
    assert.ok(p.size === null || [p.size.lens, p.size.bridge, p.size.temple].every((n) => n > 0), p.id + ' size');
    for (const c of p.colors) {
      if (!c.photos) continue;
      withPhotos.push(p.id + '/' + c.key);
      assert.ok(c.photos.length > 0, p.id + ' ' + c.key + ' has photos');
      for (const photo of c.photos) {
        const buf = fs.readFileSync(path.join(__dirname, '..', 'app', photo.src));
        assert.equal(buf.toString('hex', 0, 3), 'ffd8ff', photo.src + ' is a JPEG');
        assert.ok(photo.alt.startsWith(p.name + ' ' + c.name + ' – '), photo.src + ' alt');
      }
    }
  }
  // MOLOKA-5: every colour of every Moloka model is real (with photos), the other collections are still drawings
  const moloka = D.PRODUCTS.filter((p) => p.collection === 'moloka');
  assert.equal(moloka.length, 94);
  // MOLOKA-6 (FILIP 2026-11-29 13:56): 20 more + MR01-MR06 (P14 "Tak dodaj", PNG converted), newest first = the manufacturer's site order (import-brand refuses another)
  assert.deepEqual(moloka.map((p) => p.id), [
    // MOLOKA-10 (FILIP 2026-12-04 18:30/18:31, new on the site: MR09 and MR08, flag "new"): at the top, where the site lists them
    'mr-09', 'mr-08',
    'mm-2629', 'mm-2628', 'mm-2627', 'mr-05', 'mr-06', 'mr-04', 'mr-03', 'mr-01', 'mm-2626', 'mm-2625', 'mm-2624', 'mm-2623', 'mm-2622',
    'mm-2621', 'mm-2620', 'mm-2619', 'mm-2618', 'mm-2617', 'mm-2616', 'mm-2615', 'mm-2614', 'mm-2613', 'mm-2608', 'aj-8', 'ag-18-1',
    'ap-14-1', 'ap-5-1', 'k-2624', 'k-2623', 'k-2622', 'k-2621', 'k-2620',
    // MOLOKA-7 (FILIP 2026-11-29 17:15, P16 "kolejne 20 wg strony"): the next 20 not yet in the app, in site order
    'k-2619', 'k-2618', 'k-2617', 'k-2616', 'k-2615', 'k-2626', 'k-2625', 'rsd-6018', 'rsd-6015', 'rsd-6014', 'rsd-6013', 'rsd-6012',
    'rsd-6011', 'rsd-6010', 'z-06', 'z-05', 'z-04', 'z-02', 'z-01', 'mm-2612', 'mm-2611',
    // MOLOKA-8 (FILIP 2026-11-29 21:13 "20 teraz"): the next 20 in site order, all Satura
    'mm-2610', 'mm-2609', 'mm-2607', 'mm-2606', 'aj-23', 'aj-22', 'mm-2604', 'aj-21', 'mm-2603', 'aj-20', 'mc-2625', 'mc-2624',
    'aj-17', 'mc-2623', 'mc-2622', 'aj-11', 'mc-2621', 'aj-15', 'cp-11', 'aj-9',
    // MOLOKA-9 (FILIP 2026-11-29 23:31 "jeszcze 10"): the next 10 in site order, AJ12-AJ1 Satura, MS/MG without a line (2.5:1 photos)
    'aj-12', 'aj-7', 'aj-6', 'aj-5', 'aj-4', 'aj-1', 'ms-8480', 'ms-8471b', 'mg-6993a', 'mg-6988a',
    'mm-2602', 'mm-2432',
    // MOLOKA-11 (FILIP 2026-12-04 18:47 "dodaj", 18:51 "tak"): 7 models the maker took off its site, after every model that is on it, in the
    // order of the 2026-11-29 index.csv
    'mg-39304', 'omb-864211', 'omb-854204', 'ap-6', 'ap-1', 'mq-6673a', 'ms-8201']);
  // MM2613 C1 has no measurements on the site, C2 and C3 do: the model takes them
  assert.deepEqual(moloka.find((p) => p.id === 'mm-2613').size, { lens: 55, bridge: 22, temple: 145 });
  // MOLOKA-7: colour pages that disagree are settled in moloka-models.json - K2617 two pages of three,
  // MM2612 (1:1, C1 53-19-140, C3 53-16-145) = the C1 page, FILIP 2026-11-29 17:59 (P18, MOLOKA-7a)
  assert.deepEqual(moloka.find((p) => p.id === 'k-2617').size, { lens: 52, bridge: 19, temple: 145 });
  assert.deepEqual(moloka.find((p) => p.id === 'mm-2612').size, { lens: 53, bridge: 19, temple: 140 });
  // MOLOKA-8: MM2610 C1 54-18-140, C2 and C3 56-17-140 -> the C1 page, FILIP 2026-11-29 23:04 (P24); CP11 has no measurements on the site
  assert.deepEqual(moloka.find((p) => p.id === 'mm-2610').size, { lens: 54, bridge: 18, temple: 140 });
  assert.equal(moloka.find((p) => p.id === 'cp-11').size, null);
  // MOLOKA-9: MS8471B has no measurements on the site; MS/MG photos are 1920x768, scaled by photoFit like RSD6018
  assert.equal(moloka.find((p) => p.id === 'ms-8471b').size, null);
  // MOLOKA-10: MR09 / MR08 = 5 colours of 2 photos (links, front), "new" on the site, metal = Edelstahl, JPEGs 1920x1281 (3:2) with a measured frame
  for (const [id, size, frame] of [['mr-09', { lens: 53, bridge: 20, temple: 145 }, 0.742], ['mr-08', { lens: 51, bridge: 21, temple: 145 }, 0.739]]) {
    const p = moloka.find((x) => x.id === id);
    assert.equal(p.isNew, true, id + ' is new');
    assert.equal(p.material, 'Edelstahl');
    assert.equal(p.gender, 'Damen');
    assert.equal(p.line, null);
    assert.deepEqual(p.size, size);
    assert.deepEqual(p.photoFit, { frame, aspect: 1.5 });
    assert.deepEqual(p.colors.map((c) => c.key), ['c1', 'c2', 'c3', 'c4', 'c5']);
    for (const c of p.colors) assert.deepEqual(c.photos.map((f) => f.src.replace(/^.*-/, '')), ['front.jpg', 'links.jpg']);
  }
  for (const id of ['ms-8480', 'ms-8471b', 'mg-6993a', 'mg-6988a']) assert.equal(moloka.find((p) => p.id === id).photoFit.aspect, 2.5, id);
  // MOLOKA-10 (FILIP 2026-12-04 18:41 "zostawiamy stare kolory, ale podajemy ze nicht verfuegbar"): the 4 colours the maker took off its
  // site stay with their photos and are "out"; every other Moloka colour is in stock. A model starts with its first orderable colour.
  const outColours = moloka.flatMap((p) => p.colors.filter((c) => c.stock === 'out').map((c) => p.id + '/' + c.key));
  // MOLOKA-11 adds the colours of the 7 models taken off the site (FILIP 18:47 "dodaj", 18:51 "tak"): MG39304, AP6, AP1, MQ6673A have only
  // that colour (the whole model is "nicht verfuegbar"); OMB864211 C2, OMB854204 C1, MS8201 C1 are gone but the maker still lists the others
  assert.deepEqual(outColours, ['mr-04/c2', 'k-2620/c2', 'k-2625/c1', 'z-02/c1', 'mg-39304/c1', 'omb-864211/c2', 'omb-854204/c1', 'ap-6/c1',
    'ap-1/c1', 'mq-6673a/c3', 'ms-8201/c1']);
  const allOut = (p) => p.colors.every((c) => c.stock === 'out');
  assert.deepEqual(moloka.filter(allOut).map((p) => p.id), ['mg-39304', 'ap-6', 'ap-1', 'mq-6673a'], 'exactly 4 models are out in every colour');
  for (const id of ['mg-39304', 'ap-6', 'ap-1', 'mq-6673a']) {
    const p = moloka.find((x) => x.id === id);
    // the tile and the product page open on a colour that exists (all out: the first one), never on undefined
    assert.equal(S.firstAvailableColor(p), p.colors[0], id);
    assert.ok(p.colors[0].photos.length >= 4 && p.colors[0].photos[0].thumb, id + ' has its photos and a thumbnail');
    assert.equal(p.isNew, false, id + ' is not new (Neuheiten unchanged)');
  }
  for (const [id, first, left] of [['omb-864211', 'c3', ['c3', 'c4']], ['omb-854204', 'c4', ['c4']], ['ms-8201', 'c3', ['c3', 'c4']]]) {
    const p = moloka.find((x) => x.id === id);
    assert.equal(S.firstAvailableColor(p).key, first, id + ' starts on the first colour that can be ordered');
    assert.deepEqual(p.colors.filter((c) => c.stock !== 'out').map((c) => c.key), left, id + ' keeps the colours the maker still lists');
    assert.equal(p.colors[0].stock, 'out', id + ': its first colour is the one that is gone');
  }
  // size from the site's colour pages (MQ6673A has none); MS8201 "54 mm - ... 19 mm - ... 142 mm" text; no line for MG / MQ / MS (MOLOKA brand)
  assert.deepEqual(moloka.find((p) => p.id === 'mg-39304').size, { lens: 54, bridge: 19, temple: 142 });
  assert.equal(moloka.find((p) => p.id === 'mq-6673a').size, null);
  assert.deepEqual(moloka.find((p) => p.id === 'ms-8201').size, { lens: 54, bridge: 19, temple: 142 });
  assert.deepEqual(moloka.find((p) => p.id === 'omb-864211').size, { lens: 56, bridge: 19, temple: 148 });
  assert.deepEqual(moloka.filter((p) => p.line === 'satura').slice(-2).map((p) => p.id), ['ap-6', 'ap-1']);
  assert.deepEqual(moloka.filter((p) => p.line === 'zorella').slice(-2).map((p) => p.id), ['omb-864211', 'omb-854204']);
  // photo fit: MG39304 1920x768 (2.5:1, frame 96.7 %), MQ6673A 2.62:1 on its front (the views are 2.37-2.64), MS8201 square with the frame
  // across 96 %; AP6, AP1, OMB* are standard square photos
  assert.deepEqual(moloka.find((p) => p.id === 'mg-39304').photoFit, { frame: 0.967, aspect: 2.5 });
  assert.deepEqual(moloka.find((p) => p.id === 'mq-6673a').photoFit, { frame: 0.871, aspect: 2.62 });
  assert.deepEqual(moloka.find((p) => p.id === 'ms-8201').photoFit, { frame: 0.96, aspect: 1 });
  for (const id of ['ap-6', 'ap-1', 'omb-864211', 'omb-854204']) assert.equal(moloka.find((p) => p.id === id).photoFit, undefined, id);
  for (const id of ['k-2625', 'z-02']) {
    const p = moloka.find((x) => x.id === id);
    assert.equal(p.colors[0].stock, 'out');
    assert.equal(S.firstAvailableColor(p).key, 'c3', id + ' starts with C3');
  }
  assert.equal(S.firstAvailableColor(moloka.find((p) => p.id === 'mr-04')).key, 'c1');
  assert.equal(S.firstAvailableColor({ colors: [{ key: 'a', stock: 'out' }, { key: 'b', stock: 'out' }] }).key, 'a', 'all out: the first colour');
  assert.equal(S.firstAvailableColor({ colors: [{ key: 'a', stock: 'out' }, { key: 'b', stock: 'low' }] }).key, 'b');
  // SUCCESS-1 / BERGMAN-4: the real Success and Bergman models have photos too; the other collections are still drawings
  const real = D.PRODUCTS.filter((p) => ['moloka', 'success', 'bergman'].includes(p.collection));
  assert.deepEqual(withPhotos, real.flatMap((p) => p.colors.map((c) => p.id + '/' + c.key)));
  // FILIP 2026-11-28/29: SATURA (P8) and 51-20-140; now with all six colours, so C6 is no longer in the name,
  // KOLORY-2 (FILIP 2026-11-29 15:20): C6 no longer first (it was only his first upload), colours C1-C6, front first
  // (MM2629 is the third model since MOLOKA-10: MR09 and MR08 are above it)
  const mm2629 = S.findProduct(D.PRODUCTS, 'mm-2629');
  assert.equal(D.PRODUCTS[2], mm2629);
  assert.equal(mm2629.name, 'SATURA MM2629');
  assert.deepEqual(mm2629.size, { lens: 51, bridge: 20, temple: 140 });
  assert.deepEqual(mm2629.colors.map((c) => c.key), ['c1', 'c2', 'c3', 'c4', 'c5', 'c6']);
  assert.equal(mm2629.colors[0].photos[0].src, 'img/products/mm2629-c1-front.jpg');
  // every real model lists its colours in number order (C1, C2, ... C10), none moved to the front
  const colourNo = (c) => Number(c.name.slice(1));
  for (const p of moloka) {
    const nos = p.colors.map(colourNo);
    assert.deepEqual(nos, nos.slice().sort((a, b) => a - b), p.id + ' colours in number order');
  }
  for (const p of moloka) for (const c of p.colors) assert.match(c.photos[0].src, /-front.jpg$/, p.id + ' ' + c.key + ' front first');
});

test('Success: real models from moonlight.pl pages 1-9 replace the demo SX 201-204 (SUCCESS-1 FILIP 2026-11-30 13:34, SUCCESS-2 16:21, SUCCESS-3 17:03)', () => {
  const success = D.PRODUCTS.filter((p) => p.collection === 'success');
  // the listing's order (import refuses another), 11 models, 49 colours (48 of page 1 + JZ JO 6749 C5 from page 2,
  // SUCCESS-1a, FILIP 13:59)
  assert.deepEqual(success.map((p) => p.name), [
    // SUCCESS-5 (FILIP 2026-12-04 P48 "dodaj nowosci", 20:44): the 7 models new at the top of the listing since 2026-11-30
    'CLA XS 7580', 'EMA XS 6781', 'GNA XS 6782', 'EAA XS 6783', 'KL XS 7614', 'JE BIS 6779', 'HFA BIS 6780',
    'GP XS 6769', 'KC XS 6770', 'CG XS 6764', 'IC XS 6765', 'EH XS 6766', 'EZ XS 6767',
    'GL XS 6768', 'C XS 6762', 'AD XS 6763', 'JO 6750', 'JZ JO 6749',
    // SUCCESS-2 (FILIP 2026-11-30 16:21): pages 2-5 of the same listing, 50 models, 191 colours
    'IF CYS 6752', 'HJ CYS 6755', 'HKA CYS 6756', 'HTA CYS 6757', 'JX CYS 6751', 'HFB CYS 6753', 'GDA CYS 6754', 'GK XS 7577',
    'JR XS 7579', 'EI XS 7576', 'KA RBS 6761', 'GJ RBS 6760', 'GF RBS 6758', 'KB RBS 6759', 'CZ XS 6741', 'DE XS 6736', 'DF XS 6737',
    'BK XS 6739', 'DH XS 6740', 'BJ XS 6742', 'IE CYS 6710', 'CH XS 6735', 'CYS 6721', 'XS 6724', 'XS 6725', 'CJB XS 6717',
    'CWB XS 6718', 'DKA XS 6720', 'JM CYS 6682', 'EG XS 6743', 'GC XS 6744', 'EL XS 6733', 'GM XS 6734', 'G XS 6738', 'DK XS 6732',
    'JP CYS 6712', 'DHF XS 6746', 'JN CYS 6705', 'BJF XS 6745', 'JR XS 6714', 'JS XS 6715', 'GLN XS 6731', 'CN XS 6728',
    'GA XS 6729', 'DW XS 6730', 'IL CYS 6706', 'JH CYS 6676', 'JI CYS 6678', 'JJ CYS 6679', 'JK CYS 6680',
    // SUCCESS-3 (FILIP 2026-11-30 17:03 "do strony 9"): pages 6-9, 60 models, 192 colours
    'JO CYS 6711', 'ID CYS 6713', 'HB BIS 6683', 'HF BIS 6684', 'GS MGS 6707', 'IXF YBS 6638', 'JAF YBS 6639',
    'IYF YBS 6637', 'ITF YBS 6633', 'IVF YBS 6634', 'IWF YBS 6635', 'IZF YBS 6636', 'JG MTS 6665', 'IJ XS 6689', 'EF XS 6696', 'OKS 6649',
    'GB XS 6688', 'BJ XS 6700', 'CZ XS 6701', 'AS XS 6702', 'AT XS 6703', 'DD XS 6704', 'IH XS 6699', 'BB XS 6694', 'CK XS 6695',
    'CW XS 6687', 'DC XS 6690', 'EJ XS 6691', 'BT XS 6686', 'GN XS 6643', 'GR XS 6645', 'EH XS 6668', 'BH XS 6666', 'DB XS 6641',
    'IH XS 6646', 'CYS 6627', 'GKA XS 6675', 'DZA XS 6672', 'GPA XS 6674', 'OKS 6648', 'OKS 6650', 'OKS 6651', 'OKS 6652', 'OKS 6655',
    'OKS 6671', 'OKS 6654', 'OKS 6653', 'IS XS 6647', 'DH XS 6667', 'AD XS 6644', 'EF XS 6642', 'AT XS 6640', 'GP XS 6693', 'GN XS 6697',
    'GR XS 6698', 'GK XS 6685', 'EZ XS 6692', 'JD XS 6658', 'JC XS 6657', 'YS 5884']);
  // SUCCESS-4 (FILIP 2026-12-04 19:29, 20:22, 20:25 "Tylko te 87"): 432 colours of the "verfugbar" list + the 85 colours of the same
  // models that moonlight.pl lists only without that filter; SUCCESS-5: + 31 colours of the 7 new models + DC XS 6690 C1 (back in stock)
  assert.equal(success.reduce((n, p) => n + p.colors.length, 0), 549);
  // SUCCESS-3 had only the colours in stock (BJ XS 6700 from C2, XS 6724 from C2, CZ XS 6741 without C8); SUCCESS-4 adds the others as
  // "nicht verfuegbar" (stock 'out') and a model starts on its first colour that can be ordered
  const names = (id, want) => S.findProduct(D.PRODUCTS, id).colors.filter((c) => (want === 'out') === (c.stock === 'out')).map((c) => c.name);
  assert.deepEqual(names('bj-xs-6700', 'in'), ['C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9']);
  assert.deepEqual(names('bj-xs-6700', 'out'), ['C1']);
  assert.equal(S.firstAvailableColor(S.findProduct(D.PRODUCTS, 'bj-xs-6700')).name, 'C2');
  assert.deepEqual(names('xs-6724', 'in'), ['C2', 'C3']);
  assert.deepEqual(names('cz-xs-6741', 'in'), ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C9']);
  assert.deepEqual(S.findProduct(D.PRODUCTS, 'cz-xs-6741').colors.map((c) => c.name), ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9']);
  // exactly these Success colours are "nicht verfuegbar": the 85 added + AS XS 6702 C1 and EH XS 6668 C3, which were on the list at
  // SUCCESS-3 and are off it since (agents/chat/artefakty/SUCCESS-4/run/split2.out)
  const outColours = success.flatMap((p) => p.colors.filter((c) => c.stock === 'out').map((c) => p.id + '/' + c.key));
  assert.equal(outColours.length, 87);
  assert.deepEqual(success.filter((p) => p.colors.some((c) => c.stock === 'out')).length, 47);
  assert.deepEqual(outColours.filter((x) => /^(as-xs-6702|eh-xs-6668)\//.test(x)),
    ['as-xs-6702/c1', 'eh-xs-6668/c1', 'eh-xs-6668/c3', 'eh-xs-6668/c4', 'eh-xs-6668/c5', 'eh-xs-6668/c6', 'eh-xs-6668/c7', 'eh-xs-6668/c8', 'eh-xs-6668/c9']);
  assert.deepEqual(names('eh-xs-6668', 'in'), ['C2']);
  assert.deepEqual(outColours.filter((x) => /^(hfb-cys-6753|gf-rbs-6758|ys-5884|jr-xs-6714)\//.test(x)),
    ['hfb-cys-6753/c1', 'hfb-cys-6753/c2', 'gf-rbs-6758/c3', 'jr-xs-6714/c1', 'jr-xs-6714/c2', 'jr-xs-6714/c3', 'jr-xs-6714/c4', 'ys-5884/c2']);
  // every Success model still has a colour that can be ordered (none is gone as a whole), and it starts on it
  for (const p of success) {
    const first = S.firstAvailableColor(p);
    assert.notEqual(first.stock, 'out', p.id + ' has a colour in stock');
    assert.equal(first, p.colors.find((c) => c.stock !== 'out'), p.id + ' starts on its first orderable colour');
  }
  assert.equal(S.findProduct(D.PRODUCTS, 'ei-xs-7576').colors.length, 9);
  assert.deepEqual(S.findProduct(D.PRODUCTS, 'jz-jo-6749').colors.map((c) => c.name), ['C1', 'C2', 'C3', 'C4', 'C5']);
  assert.ok(!D.PRODUCTS.some((p) => /^sx-/.test(p.id)), 'demo SX models are gone');
  // "more colours" (FILIP 13:43): up to 8 per model, in number order C1..C8 (JO 6750 is c3, c4, c5, c1, c2 on the site)
  assert.deepEqual(S.findProduct(D.PRODUCTS, 'eh-xs-6766').colors.map((c) => c.name), ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8']);
  assert.deepEqual(S.findProduct(D.PRODUCTS, 'jo-6750').colors.map((c) => c.name), ['C1', 'C2', 'C3', 'C4', 'C5']);
  // "other photo layout" (FILIP 13:43): the site shows the 3/4 view first, the app the front (tile picture), then the
  // 3/4 view, then on JO / JZ JO the frame with its strap ("set"); the "Magnetclip" models of page 5 (SUCCESS-2, FILIP 16:21
  // "na stronie 5 sa clipy") show the 3/4 view with the sun clip on, the front (tile) without it
  // SUCCESS-3: three more "Magnetclip" models on page 8
  // SUCCESS-5: the 7 new models are all "Magnetclip"
  const clipModels = ['cla-xs-7580', 'ema-xs-6781', 'gna-xs-6782', 'eaa-xs-6783', 'kl-xs-7614', 'je-bis-6779', 'hfa-bis-6780', 'gln-xs-6731', 'cn-xs-6728', 'ga-xs-6729', 'dw-xs-6730', 'gka-xs-6675', 'dza-xs-6672', 'gpa-xs-6674'];
  // SUCCESS-3: "Typ: Sonnenbrillen" (the kids' OKS models, pages 6, 8, 9) = sunglasses, "Sonnenbrille" as at Moloka (P31)
  const sunModels = ['oks-6649', 'oks-6648', 'oks-6650', 'oks-6651', 'oks-6652', 'oks-6655', 'oks-6671', 'oks-6654', 'oks-6653'];
  for (const p of success) {
    for (const c of p.colors) {
      const views = c.photos.map((ph) => /-(links-clip|\w+)\.jpg$/.exec(ph.src)[1]);
      // only JO 6750 / JZ JO 6749 have the "set" photo (SUCCESS-3: JO CYS 6711 is another model)
      const want = ['jo-6750', 'jz-jo-6749'].includes(p.id) ? ['front', 'links', 'set'] : clipModels.includes(p.id) ? ['front', 'links-clip'] : ['front', 'links'];
      assert.deepEqual(views, want, p.id + ' ' + c.key);
      assert.equal(c.photos[0].thumb, c.photos[0].src.replace('img/products/', 'img/products/thumbs/'), p.id + ' ' + c.key + ' thumb');
    }
    // 2:1 photos: the 4:3 cover tile would cut the frame, so it is shown whole (contain) at the standard frame size
    assert.equal(p.photoFit.aspect, 2, p.id);
    assert.equal(S.photoCutsFrame(p, 4 / 3, true), true, p.id);
    assert.equal(p.gender, 'Kinder', p.id);
    assert.equal(p.sun, sunModels.includes(p.id), p.id);
    assert.equal(S.sunLabel(p), sunModels.includes(p.id) ? 'Sonnenbrille' : '', p.id);
    assert.equal(p.clipOn, clipModels.includes(p.id), p.id);
    assert.ok(p.size && p.size.lens > 0, p.id + ' size from the site');
  }
  assert.equal(S.findProduct(D.PRODUCTS, 'cn-xs-6728').colors[0].photos[1].alt, 'CN XS 6728 C1 – Ansicht links mit Sonnenclip');
  assert.equal(S.findProduct(D.PRODUCTS, 'jo-6750').colors[0].photos[2].alt, 'JO 6750 C1 – Lieferumfang');
  assert.deepEqual(S.findProduct(D.PRODUCTS, 'gp-xs-6769').size, { lens: 52, bridge: 17, temple: 143 });
  // site "Kunststoff" = TR-90 as a rule (FILIP 13:57-13:58, P27)
  assert.equal(S.findProduct(D.PRODUCTS, 'gp-xs-6769').material, 'Kunststoff - TR-90');
  // the site's "PEBAX" is shown as TR-90 as well (MAT-3, FILIP 2026-11-30 15:43): every Success model says the same
  assert.equal(S.findProduct(D.PRODUCTS, 'jo-6750').material, 'Kunststoff - TR-90');
  // SUCCESS-2: FILIP 16:21 / 16:27 - 6761, 6758, 6760, 6759, 6717, 6720 are "Acetat" (the site: Acetat, TR90, Kunststoff);
  // the site's "Metall" = "Edelstahl" (MAT-2); every other Success frame "Kunststoff - TR-90"
  const acetat = ['ka-rbs-6761', 'gj-rbs-6760', 'gf-rbs-6758', 'kb-rbs-6759', 'cjb-xs-6717', 'dka-xs-6720'];
  const metal = ['if-cys-6752', 'hj-cys-6755', 'hka-cys-6756', 'hta-cys-6757', 'jx-cys-6751', 'hfb-cys-6753', 'gda-cys-6754',
    'ie-cys-6710', 'xs-6724', 'xs-6725', 'jm-cys-6682', 'jp-cys-6712', 'jn-cys-6705', 'il-cys-6706', 'jh-cys-6676', 'ji-cys-6678',
    'jj-cys-6679', 'jk-cys-6680',
    // SUCCESS-3: pages 6-9
    'jo-cys-6711', 'id-cys-6713', 'hb-bis-6683', 'hf-bis-6684', 'gs-mgs-6707', 'ixf-ybs-6638', 'jaf-ybs-6639', 'iyf-ybs-6637',
    'itf-ybs-6633', 'ivf-ybs-6634', 'iwf-ybs-6635', 'izf-ybs-6636', 'cys-6627', 'jd-xs-6658', 'jc-xs-6657',
    // SUCCESS-5: site "Metall"
    'je-bis-6779', 'hfa-bis-6780'];
  for (const p of success) {
    // SUCCESS-3: the site's "Titan" (YS 5884) = the app's "Titan"
    const want = acetat.includes(p.id) ? 'Acetat' : metal.includes(p.id) ? 'Edelstahl' : p.id === 'ys-5884' ? 'Titan' : 'Kunststoff - TR-90';
    assert.equal(p.material, want, p.id + ' material');
  }
  for (const p of D.PRODUCTS) assert.doesNotMatch(p.material, /pebax/i, p.id + ' material');
  // "Neu" flag on the site: the XS models yes, JO / JZ JO no
  // SUCCESS-5: + the 7 new models, all "Neu" on the site
  assert.deepEqual(success.filter((p) => p.isNew).length, 16);
  assert.deepEqual(success.slice(0, 7).map((p) => p.isNew), [true, true, true, true, true, true, true]);
  // DC XS 6690 C1 is back on the verfugbar list: in stock, the model starts on it
  assert.deepEqual(names('dc-xs-6690', 'in'), ['C1', 'C2', 'C3', 'C4', 'C5']);
  assert.equal(S.firstAvailableColor(S.findProduct(D.PRODUCTS, 'dc-xs-6690')).name, 'C1');
  // ids are unique across all collections
  assert.equal(new Set(D.PRODUCTS.map((p) => p.id)).size, D.PRODUCTS.length);
});

test('Bergman: every clip-on frame of bergman.pl replaces the demo BG 301-304 (BERGMAN-4, FILIP 2026-11-30 19:36-19:42)', () => {
  // BERGMAN-SUN-1: the clip-ons = app/js/bergman.js; the sunglasses of the same collection come after them (own test)
  const bergman = D.PRODUCTS.filter((p) => p.collection === 'bergman' && !p.sun);
  // the listing's order (import refuses another); the site mixes its collections, so the lines interleave
  assert.deepEqual(bergman.map((p) => p.id), ['bergman-5978', 'orange-8940', 'bergman-bc104', 'bergman-bc145', 'bergman-bc156',
    'bergman-bc194', 'bergman-bc214', 'bergman-bc230', 'bergman-bc310', 'bergman-bc326', 'bergman-bc340', 'bergman-bc355', 'bergman-bc404',
    'bergman-bc423', 'bergman-bc443', 'bergman-bc448', 'bergman-bc465', 'bergman-bc474', 'bergman-bc482', 'bergman-bc525', 'bergman-bc585',
    'bergman-bc614', 'bergman-bc633', 'bergman-bc654', 'bergman-bc717', 'bergman-bc723', 'bergman-bc728', 'bergman-bc781', 'bergman-bc810',
    'bergman-bc812', 'bergman-bc873', 'bergman-bc910', 'bergman-bc925', 'nordik-nc121', 'nordik-nc170', 'nordik-nc204', 'nordik-nc257',
    'nordik-nc368', 'nordik-nc410', 'nordik-nc436', 'nordik-nc548', 'nordik-nc614', 'nordik-nc722', 'nordik-nc761', 'orange-oc186',
    'orange-oc212', 'orange-oc255', 'orange-oc277', 'orange-oc320', 'orange-oc501', 'orange-oc580']);
  assert.equal(bergman.reduce((n, p) => n + p.colors.length, 0), 86);
  assert.ok(!D.PRODUCTS.some((p) => /^bg-/.test(p.id)), 'demo BG models are gone (FILIP 19:41)');
  // the line is the collection on the site, the name like Moloka's "SATURA MM2629"
  for (const p of bergman) {
    assert.equal(p.id, p.line + '-' + p.name.split(' ')[1].toLowerCase(), p.id);
    assert.equal(p.name.split(' ')[0], p.line.toUpperCase(), p.id);
  }
  // FILIP 19:38: every frame has its sun clip included; some also a night-driving clip for an extra price
  const night = ['bergman-5978', 'bergman-bc145', 'bergman-bc156', 'bergman-bc214', 'bergman-bc230', 'bergman-bc326', 'bergman-bc340',
    'bergman-bc423', 'bergman-bc443', 'bergman-bc448', 'bergman-bc474', 'bergman-bc482', 'bergman-bc585', 'bergman-bc633', 'bergman-bc654',
    'bergman-bc717', 'bergman-bc723', 'bergman-bc812', 'bergman-bc873', 'bergman-bc910', 'nordik-nc121', 'nordik-nc170', 'nordik-nc204',
    'nordik-nc257', 'nordik-nc368', 'nordik-nc410', 'nordik-nc436', 'nordik-nc614'];
  assert.deepEqual(bergman.filter((p) => p.nightClip).map((p) => p.id), night);
  for (const p of bergman) {
    assert.equal(p.clipOn, true, p.id);
    assert.equal(p.sun, false, p.id);
    assert.equal(S.sunLabel(p), '', p.id);
    assert.ok(p.size && p.size.lens > 0, p.id + ' size from the site');
    assert.deepEqual(p.photoFit && p.photoFit.aspect, 2.17, p.id);
    for (const c of p.colors) {
      // the frame alone first (tile), then with the sun clip; the night clip (extra price) last
      const views = c.photos.map((ph) => /-(front-nachtclip|front-clip|links-clip|front|links)\.jpg$/.exec(ph.src)[1]);
      assert.deepEqual(views, ['front', 'front-clip', 'links', 'links-clip'].concat(p.nightClip ? ['front-nachtclip'] : []), p.id + ' ' + c.key);
    }
  }
  assert.deepEqual(S.findProduct(D.PRODUCTS, 'bergman-5978').colors[0].photos.map((ph) => ph.alt), ['BERGMAN 5978 C3 – Vorderansicht',
    'BERGMAN 5978 C3 – Vorderansicht mit Sonnenclip', 'BERGMAN 5978 C3 – Ansicht links', 'BERGMAN 5978 C3 – Ansicht links mit Sonnenclip',
    'BERGMAN 5978 C3 – Nachtfahrclip (gegen Aufpreis)']);
  // D33: the "front nachtclip" photo is the night-driving clip alone (no frame), so its alt names the clip, not a view of the frame
  for (const p of bergman) for (const c of p.colors) for (const ph of c.photos) {
    assert.equal(/-front-nachtclip\.jpg$/.test(ph.src), /– Nachtfahrclip \(gegen Aufpreis\)$/.test(ph.alt), ph.src + ' ' + ph.alt);
  }
  assert.deepEqual(S.findProduct(D.PRODUCTS, 'bergman-5978').size, { lens: 55, bridge: 17, temple: 140 });
  // the site's words: Metal = Edelstahl (MAT-2), TR = TR-90 (as Success), Płyta = Acetat, Ultem; unisex = Damen & Herren
  const count = (f) => bergman.reduce((o, p) => { o[f(p)] = (o[f(p)] || 0) + 1; return o; }, {});
  assert.deepEqual(count((p) => p.material), { Edelstahl: 24, 'Kunststoff - TR-90': 8, Ultem: 18, Acetat: 1 });
  assert.deepEqual(count((p) => p.gender), { Herren: 20, Kinder: 8, Damen: 22, 'Damen & Herren': 1 });
  assert.deepEqual(count((p) => p.line), { bergman: 32, orange: 8, nordik: 11 });
  assert.equal(S.findProduct(D.PRODUCTS, 'bergman-bc614').gender, 'Damen & Herren');
  assert.equal(S.findProduct(D.PRODUCTS, 'nordik-nc121').material, 'Acetat');
  // "Nowość" on the site
  assert.equal(bergman.filter((p) => p.isNew).length, 12);
  assert.ok(S.filterProducts(D.PRODUCTS, null, 'ultem', false).every((p) => p.collection === 'bergman'));
});

test('Bergman sunglasses (BERGMAN-SUN-1, FILIP 2026-12-04 22:23, 22:26 "1 tak, 2 tak"): every model of bergman.pl/ss-all-pl after the clip-ons', () => {
  const SUN = require('../app/js/bergmansun.js');
  const CLIP = require('../app/js/bergman.js');
  const sun = D.PRODUCTS.filter((p) => p.collection === 'bergman' && p.sun);
  // "Alle Bergman" = the 51 clip-ons, then the 156 sunglasses in the listing's order (the import refuses another)
  assert.deepEqual(S.filterProducts(D.PRODUCTS, 'bergman', '', false).map((p) => p.id), CLIP.products.concat(SUN.products).map((p) => p.id));
  assert.equal(CLIP.products.length, 51);
  assert.deepEqual(sun.map((p) => p.id), SUN.products.map((p) => p.id));
  assert.equal(sun.length, 156);
  assert.equal(sun.reduce((n, p) => n + p.colors.length, 0), 288);
  assert.deepEqual([sun[0].id, sun[1].id, sun[155].id], ['bergman-b100', 'bergman-b107', 'orange-o619']);
  // the "Sonnenbrillen" chip = exactly these; the line chips show both kinds of their line
  assert.deepEqual(S.filterProducts(D.PRODUCTS, 'bergman', '', false, S.SUN_LINE).map((p) => p.id), sun.map((p) => p.id));
  assert.equal(S.SUN_LINE, 'sonnenbrillen');
  const inLine = (id) => S.filterProducts(D.PRODUCTS, 'bergman', '', false, id);
  assert.deepEqual([inLine('bergman').length, inLine('nordik').length, inLine('orange').length], [32 + 147, 11, 8 + 9]);
  assert.ok(inLine('orange').some((p) => p.sun) && inLine('orange').some((p) => p.clipOn));
  // Nowość on the site = Neu (FILIP 2): 74 models
  assert.equal(sun.filter((p) => p.isNew).length, 74);
  for (const p of sun) {
    assert.equal(p.clipOn, false, p.id);
    assert.equal(p.nightClip, undefined, p.id);
    assert.equal(S.sunLabel(p), 'Sonnenbrille', p.id);
    assert.deepEqual(S.extraSpecs(p), [], p.id);
    assert.equal(p.id, p.line + '-' + p.name.split(' ')[1].toLowerCase(), p.id);
    assert.equal(p.name.split(' ')[0], p.line.toUpperCase(), p.id);
    assert.ok(p.size && p.size.lens > 0, p.id + ' size from the site');
    assert.equal(p.photoFit.aspect, 2.17, p.id);
    assert.equal(p.price, 44.9, p.id);
    for (const c of p.colors) {
      assert.equal(c.stock, 'in', p.id + ' ' + c.key);
      // the frame alone first (tile, thumbnail), then - on the 5 models bergman.pl shows with a chain - the same view with it
      const views = c.photos.map((ph) => /-(front-kette|links-kette|front|links)\.jpg$/.exec(ph.src)[1]);
      const chain = ['bergman-b163', 'bergman-b169', 'bergman-b178', 'bergman-b209', 'bergman-b291'].includes(p.id);
      assert.deepEqual(views, chain ? ['front', 'front-kette', 'links', 'links-kette'] : ['front', 'links'], p.id + ' ' + c.key);
      assert.deepEqual(c.photos.map((ph) => Boolean(ph.thumb)), views.map((v, i) => i === 0), p.id + ' ' + c.key + ' thumbnail only on the first');
    }
  }
  assert.deepEqual(S.findProduct(D.PRODUCTS, 'bergman-b163').colors[0].photos.map((ph) => ph.alt), ['BERGMAN B163 C1 – Vorderansicht',
    'BERGMAN B163 C1 – Vorderansicht mit Kette', 'BERGMAN B163 C1 – Ansicht links', 'BERGMAN B163 C1 – Ansicht links mit Kette']);
  // the site's words, as for the clip-ons; "TPEE" = the 9 Orange kids' sunglasses
  const count = (f) => sun.reduce((o, p) => { o[f(p)] = (o[f(p)] || 0) + 1; return o; }, {});
  assert.deepEqual(count((p) => p.material), { Acetat: 108, Edelstahl: 22, 'Kunststoff - TR-90': 17, 'Kunststoff - TPEE': 9 });
  assert.deepEqual(count((p) => p.gender), { Damen: 104, Herren: 41, 'Damen & Herren': 2, Kinder: 9 });
  assert.deepEqual(count((p) => p.line), { bergman: 147, orange: 9 });
  assert.deepEqual(sun.filter((p) => p.material === 'Kunststoff - TPEE').map((p) => p.id), sun.filter((p) => p.gender === 'Kinder').map((p) => p.id));
  assert.ok(sun.filter((p) => p.gender === 'Kinder').every((p) => p.line === 'orange'));
  // the sunglasses' photos and thumbnails share img/products/ with every brand: no file name of two products
  const files = D.PRODUCTS.flatMap((p) => p.colors.flatMap((c) => (c.photos || []).map((ph) => ph.src)));
  assert.equal(new Set(files).size, files.length);
});

test('lines: Moloka has sub-collections (FILIP 2026-11-29), every line has models and filters its feed', () => {
  const moloka = D.COLLECTIONS.find((c) => c.id === 'moloka');
  assert.deepEqual(moloka.lines.map((l) => l.name), ['Satura', 'Premium Size', 'Essence', 'Hypnotize', 'Kanza', 'Zorella']);
  // BERGMAN-4: the Bergman group's collections on bergman.pl are Bergman's lines
  const bergman = D.COLLECTIONS.find((c) => c.id === 'bergman');
  // BERGMAN-SUN-1 (FILIP 2026-12-04 22:26 "1 tak"): first the "Sonnenbrillen" chip (all sunglasses of the brand), each line once
  assert.deepEqual(bergman.lines.map((l) => l.name), ['Sonnenbrillen', 'Bergman', 'Nordik', 'Orange']);
  for (const l of bergman.lines) assert.ok(S.filterProducts(D.PRODUCTS, 'bergman', '', false, l.id).length > 0, l.id + ' has models');
  for (const c of D.COLLECTIONS) if (c.id !== 'moloka' && c.id !== 'bergman') assert.equal(c.lines, undefined, c.id + ' has no lines yet');
  for (const p of D.PRODUCTS) {
    if (p.line == null) continue;
    const c = D.COLLECTIONS.find((x) => x.id === p.collection);
    assert.ok(c.lines && c.lines.some((l) => l.id === p.line), p.id + ' line belongs to its collection');
  }
  const ids = (list) => list.map((p) => p.id);
  for (const l of moloka.lines) assert.ok(S.filterProducts(D.PRODUCTS, 'moloka', '', false, l.id).length > 0, l.id + ' has models');
  assert.deepEqual(ids(S.filterProducts(D.PRODUCTS, 'moloka', '', false, 'satura')), ['mm-2629', 'mm-2626', 'mm-2623', 'mm-2622',
    'mm-2621', 'mm-2620', 'mm-2613', 'mm-2608', 'aj-8', 'ag-18-1', 'ap-14-1', 'ap-5-1', 'mm-2612', 'mm-2611',
    'mm-2610', 'mm-2609', 'mm-2607', 'mm-2606', 'aj-23', 'aj-22', 'mm-2604', 'aj-21', 'mm-2603', 'aj-20', 'mc-2625', 'mc-2624',
    'aj-17', 'mc-2623', 'mc-2622', 'aj-11', 'mc-2621', 'aj-15', 'cp-11', 'aj-9', 'aj-12', 'aj-7', 'aj-6', 'aj-5', 'aj-4', 'aj-1',
    'ap-6', 'ap-1']);
  assert.deepEqual(ids(S.filterProducts(D.PRODUCTS, 'moloka', '', false, 'kanza')), ['k-2624', 'k-2623', 'k-2622', 'k-2621', 'k-2620',
    'k-2619', 'k-2618', 'k-2617', 'k-2616', 'k-2615', 'k-2626', 'k-2625']);
  // no line = the whole brand, models without a line (MOLOKA MM2628) included
  assert.equal(S.filterProducts(D.PRODUCTS, 'moloka', '', false).length, 94);
  const zorella = ['rsd-6018', 'rsd-6015', 'rsd-6014', 'rsd-6013', 'rsd-6012', 'rsd-6011', 'rsd-6010', 'z-06', 'z-05', 'z-04', 'z-02', 'z-01', 'omb-864211', 'omb-854204'];
  assert.deepEqual(ids(S.filterProducts(D.PRODUCTS, 'moloka', 'zorella', false)), zorella);
  assert.deepEqual(ids(S.filterProducts(D.PRODUCTS, 'moloka', '', false, 'zorella')), zorella);
});

test('materials: acetate frames say "Acetat" everywhere, never "Kunststoff" (FILIP 2026-11-29); Success keeps "Kunststoff" (P27)', () => {
  // FILIP 2026-11-30 13:57-13:58 (P27): Success kids' frames are plastic (TR-90), not acetate - "Kunststoff" only there;
  // BERGMAN-4: bergman.pl's "TR" is the same "Kunststoff - TR-90"
  for (const p of D.PRODUCTS) {
    assert.doesNotMatch(p.material, /Azetat/, p.id + ' material');
    if (p.collection !== 'success' && p.collection !== 'bergman') assert.doesNotMatch(p.material, /Kunststoff/, p.id + ' material');
    // BERGMAN-SUN-1: bergman.pl's "TPEE" (the Orange kids' sunglasses) = "Kunststoff - TPEE"
    if (/Kunststoff/.test(p.material)) {
      assert.equal(p.material, /TPEE/.test(p.material) && p.line === 'orange' && p.sun ? 'Kunststoff - TPEE' : 'Kunststoff - TR-90', p.id + ' material');
    }
  }
  const moloka = D.PRODUCTS.filter((p) => p.collection === 'moloka');
  assert.ok(moloka.some((p) => p.material === 'Acetat'), 'a Moloka model in acetate');
  assert.ok(moloka.some((p) => p.material === 'Edelstahl / Acetat'), 'a Moloka model in metal and acetate');
  // search finds the new word
  assert.ok(S.filterProducts(D.PRODUCTS, null, 'acetat', false).some((p) => p.collection === 'moloka'));
});

test('materials: a maker metal is "Edelstahl" in every brand, never "Metall" (MAT-2, FILIP 2026-11-30 14:55-14:57)', () => {
  for (const p of D.PRODUCTS) assert.doesNotMatch(p.material, /metal/i, p.id + ' material');
  const moloka = D.PRODUCTS.filter((p) => p.collection === 'moloka');
  assert.equal(moloka.filter((p) => p.material === 'Edelstahl').length, 44);
  assert.equal(moloka.filter((p) => p.material === 'Edelstahl / Acetat').length, 12);
  // BERGMAN-4: bergman.pl's "Metal" = "Edelstahl" too
  assert.equal(S.findProduct(D.PRODUCTS, 'bergman-5978').material, 'Edelstahl');
  assert.equal(S.findProduct(D.PRODUCTS, 'nc-501').material, 'Titan');
  assert.ok(S.filterProducts(D.PRODUCTS, null, 'edelstahl', false).some((p) => p.collection === 'moloka'));
});

test('photo scale: a model shot with more margin looks as big as the others in every picture box (FILIP 2026-11-29)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  // width / height from the JPEG SOF marker
  function jpegAspect(file) {
    const b = fs.readFileSync(file);
    for (let i = 2; i + 9 < b.length && b[i] === 0xff; i += 2 + b.readUInt16BE(i + 2)) {
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return b.readUInt16BE(i + 7) / b.readUInt16BE(i + 5);
    }
    throw new Error('no JPEG size in ' + file);
  }
  const std = { photoFit: { frame: 0.89, aspect: 1 } };
  // frame width in the box = frame * shown photo width * scale: the same as a standard photo's 0.89 in every box
  const mm2432 = S.findProduct(D.PRODUCTS, 'mm-2432');
  assert.deepEqual(mm2432.photoFit, { frame: 0.48, aspect: 1.5 });
  assert.equal(S.photoScale(mm2432, 4 / 3, true), 1.648); // tile: 4:3 cover, 3:2 photo shown 1.125 x box width
  assert.equal(S.photoScale(mm2432, 1, false), 1.854); // product gallery and colour tile (KOLORY-1): square box, contain
  for (const [box, cover] of [[4 / 3, true], [1, false]]) assert.equal(S.photoScale(std, box, cover), 1);
  assert.equal(S.photoScale(S.findProduct(D.PRODUCTS, 'mm-2629'), 1, false), 1, 'square photos are not scaled');
  assert.equal(S.photoScale(D.PRODUCTS.find((p) => !p.colors[0].photos), 1, false), 1, 'drawn demo model');
  const successIds = D.PRODUCTS.filter((p) => p.collection === 'success').map((p) => p.id);
  assert.equal(successIds.length, 128);
  const bergmanIds = D.PRODUCTS.filter((p) => p.collection === 'bergman').map((p) => p.id);
  assert.equal(bergmanIds.length, 51 + 156); // BERGMAN-SUN-1: the sunglasses, same 900x415 photos
  // every model with photos that are not square has photoFit, and its aspect is the real one
  for (const p of D.PRODUCTS) {
    for (const c of p.colors) {
      for (const photo of c.photos || []) {
        const a = Math.round(100 * jpegAspect(path.join(__dirname, '..', 'app', photo.src))) / 100;
        // MOLOKA-11: the four photos of MQ6673A C3 are cut by hand (2.37-2.64:1): the model's aspect is its front's (2.62), the others
        // are all wider than any box the app draws (4:3 cover, square contain), where the width of the box decides, not the aspect
        if (p.id === 'mq-6673a') {
          assert.ok(a > 2.3 && a < 2.7, photo.src + ' aspect ' + a);
          assert.equal(p.photoFit.aspect, 2.62);
        } else if (a !== 1 || p.photoFit) assert.equal(p.photoFit && p.photoFit.aspect, a, photo.src + ' aspect ' + a + ' needs photoFit');
      }
    }
  }
  assert.deepEqual(D.PRODUCTS.filter((p) => p.photoFit).map((p) => p.id), ['mr-09', 'mr-08', 'mr-05', 'mr-06', 'mr-04', 'mr-03', 'mr-01', 'rsd-6018',
    'rsd-6015', 'rsd-6014', 'rsd-6013', 'rsd-6012', 'rsd-6011', 'rsd-6010', 'z-06', 'z-05', 'z-04', 'z-02', 'z-01',
    'ms-8480', 'ms-8471b', 'mg-6993a', 'mg-6988a', 'mm-2432',
    // MOLOKA-11: MG39304 and MQ6673A (wide photos), MS8201 (square, frame across 96 %)
    'mg-39304', 'mq-6673a', 'ms-8201',
    // SUCCESS-1: every Success photo is 1600x800 (2:1) - all 128 models (pages 1-9, SUCCESS-2, SUCCESS-3; SUCCESS-5 the 7 new ones)
    ...successIds,
    // BERGMAN-4: every bergman.pl photo is 900x415 (2.17:1); BERGMAN-SUN-1 the sunglasses too
    ...bergmanIds]);
  // MOLOKA-9: MS/MG photos are 1920x768 (2.5:1) with the frame across ~96 % of the width; the 4:3 cover tile would show
  // only the middle 53 % of the photo (the bridge), so the tile shows it with contain (whole width) and scales it a
  // little down, like the square gallery
  const ms8480 = S.findProduct(D.PRODUCTS, 'ms-8480');
  assert.deepEqual(ms8480.photoFit, { frame: 0.957, aspect: 2.5 });
  assert.equal(S.photoCutsFrame(ms8480, 4 / 3, true), true);
  assert.equal(S.photoScale(ms8480, 4 / 3, true), 0.93);
  assert.equal(S.photoCutsFrame(ms8480, 1, false), false, 'contain never cuts');
  assert.equal(S.photoScale(ms8480, 1, false), 0.93);
  // MOLOKA-7: Z01-Z06 are 3:2 PNGs on the site (JPEG in the app) with little margin, so they are scaled down a little
  assert.deepEqual(S.findProduct(D.PRODUCTS, 'z-05').photoFit, { frame: 0.928, aspect: 1.5 });
  assert.ok(S.photoScale(S.findProduct(D.PRODUCTS, 'z-05'), 1, false) < 1, 'Z05 in a square box');
  // the 4:3 cover tile shows 1 / 1.125 = 89 % of a 3:2 photo: Z05 (frame 93 %) lost its temple tips before MOLOKA-9, now
  // contain; RSD6018 (frame 73 %) and MM2432 (48 %) fit and stay cover
  assert.deepEqual(D.PRODUCTS.filter((p) => S.photoCutsFrame(p, 4 / 3, true)).map((p) => p.id),
    ['z-06', 'z-05', 'z-04', 'z-01', 'ms-8480', 'ms-8471b', 'mg-6993a', 'mg-6988a', 'mg-39304', 'mq-6673a',
      // SUCCESS-1: 2:1 photos, frame ~94-99 % of the width - the 4:3 tile shows them whole (contain), like MS/MG
      ...successIds,
      // BERGMAN-4: 2.17:1 photos, frame ~91-94 % of the width - contain as well
      ...bergmanIds]);
  assert.equal(S.photoScale(S.findProduct(D.PRODUCTS, 'z-05'), 4 / 3, true), 0.959);
  // in every box the frame of a photo that fits = standard width 0.89 x the standard photo's shown width (frame visible whole)
  for (const p of D.PRODUCTS.filter((x) => x.photoFit)) {
    for (const [box, cover] of [[4 / 3, true], [1, false]]) {
      const own = cover && !S.photoCutsFrame(p, box, cover);
      const shownW = own ? Math.max(1, p.photoFit.aspect / box) : Math.min(1, p.photoFit.aspect / box);
      assert.ok(p.photoFit.frame * shownW <= 1, p.id + ': the whole frame is in the box');
    }
  }
});

test('masonry columns (MOLOKA-6): item i in column i % n, rows read in list order; fromColumns undoes it', () => {
  const list = ['mm-2629', 'mm-2628', 'mm-2627', 'mm-2626', 'mm-2625', 'mm-2624', 'mm-2623'];
  assert.deepEqual(S.toColumns(list, 2), [['mm-2629', 'mm-2627', 'mm-2625', 'mm-2623'], ['mm-2628', 'mm-2626', 'mm-2624']]);
  assert.deepEqual(S.toColumns(list, 3), [['mm-2629', 'mm-2626', 'mm-2623'], ['mm-2628', 'mm-2625'], ['mm-2627', 'mm-2624']]);
  // top row = the first n items, in order
  for (const n of [2, 3, 4, 5]) assert.deepEqual(S.toColumns(list, n).map((c) => c[0]), list.slice(0, n));
  for (const n of [1, 2, 3, 4, 5, 9]) assert.deepEqual(S.fromColumns(S.toColumns(list, n)), list, 'round trip n=' + n);
  // another column count from an existing layout (resize across a breakpoint)
  assert.deepEqual(S.toColumns(S.fromColumns(S.toColumns(list, 2)), 3), S.toColumns(list, 3));
  assert.deepEqual(S.toColumns([], 2), [[], []]);
  assert.deepEqual(S.toColumns(list, 0), [list]);
});

test('seededRandom: same seed = same numbers in [0, 1), another seed = other numbers', () => {
  const take = (seed) => { const r = S.seededRandom(seed); return Array.from({ length: 50 }, r); };
  assert.deepEqual(take(7), take(7));
  assert.notDeepEqual(take(7), take(8));
  assert.ok(take(4294967295).every((x) => x >= 0 && x < 1));
});

// the plan laid out as the feed: cell of a card = its product index + cards before it (as mixMoods in app.js)
function moodCells(plan) { return plan.map((m, b) => m.before + b); }

// products of every page of feedPages: counts only
function pageCounts(total, cols, feed) { return S.feedPages(total, cols, feed).map((p) => p.count); }

test('pages of the feed (STRONA-1, STRONA-2 "60" FILIP 04:35): page sizes, p from the address', () => {
  assert.deepEqual(D.FEED, { perPage: 60, moodPages: 2 });
  // without brand cards (a brand, a line, a search): 60 products a page, an empty list is one empty page
  assert.deepEqual(pageCounts(0, [], D.FEED), [0]);
  assert.deepEqual(pageCounts(1, [], D.FEED), [1]);
  assert.deepEqual(pageCounts(60, [], D.FEED), [60]);
  assert.deepEqual(pageCounts(61, [], D.FEED), [60, 1]);
  assert.deepEqual(pageCounts(85, [], D.FEED), [60, 25]);
  assert.deepEqual(pageCounts(121, [], D.FEED), [60, 60, 1]);
  // p from the address: garbage, 0 or negative = page 1, past the end = the last page
  for (const [p, want] of [[undefined, 1], ['', 1], ['abc', 1], ['0', 1], ['-3', 1], ['1', 1], ['2', 2], ['3', 3], ['4', 3], ['99', 3], ['2x', 2]]) {
    assert.equal(S.pageOf(p, 3), want, 'p=' + p);
  }
  assert.equal(S.pageOf('5', 1), 1);
  // "Alle" (cards on pages 1 and 2): the cards count towards the 60 tiles, so 54 products + 6 cards, from page 3 60 products
  assert.deepEqual(S.feedPages(101, D.COLLECTIONS, D.FEED), [{ start: 0, count: 54, cards: 6 }, { start: 54, count: 47, cards: 6 }]);
  assert.deepEqual(pageCounts(200, D.COLLECTIONS, D.FEED), [54, 54, 60, 32]);
  // every product exactly once, in order; every page but the last = 60 tiles; cards = what the page plan shows
  for (const cols of [[], PAGE_COLS, D.COLLECTIONS]) {
    for (let total = 0; total <= 260; total++) {
      const pages = S.feedPages(total, cols, D.FEED);
      const where = cols.length + ' collections, ' + total;
      pages.forEach((p, i) => {
        assert.equal(p.start, i ? pages[i - 1].start + pages[i - 1].count : 0, where + ' start ' + i);
        if (i < pages.length - 1) assert.equal(p.count + p.cards, 60, where + ' tiles on page ' + (i + 1));
        assert.equal(p.cards, S.moodPagePlan(total, i + 1, cols, 4, 7, D.FEED).length, where + ' cards on page ' + (i + 1));
        if (i >= 2) assert.equal(p.cards, 0, where + ' no cards from page 3');
      });
      assert.equal(pages[pages.length - 1].start + pages[pages.length - 1].count, total, where + ' all products');
      assert.ok(pages.every((p) => p.count > 0) || total === 0, where + ' no empty page');
    }
  }
  // p from the address: garbage, 0 or negative = page 1, past the end = the last page (pageOf, as before)
  assert.equal(S.pageOf('3', S.feedPages(101, D.COLLECTIONS, D.FEED).length), 2);
});

test('tile shapes by place in the grid (STRONA-2, FILIP 04:33 phone): every column runs through all shapes, columns end level', () => {
  // heights of the 6 RATIOS of app.js (height / width) and a brand card (aspect-ratio 3 / 4.4 in app.css), name lines ~0.3
  const app = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'app', 'js', 'app.js'), 'utf8');
  const ratios = app.match(/var RATIOS = \[([^\]]+)\]/)[1].match(/'[^']+'/g).map((x) => x.slice(1, -1).split(' / ').map(Number));
  assert.equal(ratios.length, 6);
  const H = ratios.map(([w, h]) => h / w);
  const META = 0.3;
  const CARD = 4.4 / 3;
  const tile = H.reduce((a, b) => a + b) / H.length + META;
  function spread(isCard, n) {
    const shapes = S.tileShapes(isCard, n, H.length);
    const cols = Array(n).fill(0);
    shapes.forEach((s, cell) => { cols[cell % n] += s < 0 ? CARD : H[s] + META; });
    return (Math.max(...cols) - Math.min(...cols)) / tile;
  }
  // the old pattern (shape = product index % 6) for comparison: on a phone 48 products left ~5 tiles of space
  const old = Array(2).fill(0);
  for (let i = 0; i < 48; i++) old[i % 2] += H[i % 6] + META;
  assert.ok((Math.max(...old) - Math.min(...old)) / tile > 5, 'the gap FILIP saw');
  for (const n of [2, 3, 4, 5]) {
    // a full page without cards (brand, line, search) and a full "Alle" page with its 6 cards, many layouts
    assert.ok(spread(Array(60).fill(false), n) < 0.5, n + ' columns, 60 products');
    for (let seed = 1; seed <= 100; seed++) {
      const plan = S.moodPagePlan(101, 1, D.COLLECTIONS, n, seed, D.FEED);
      const at = new Set(plan.map((m) => m.before));
      const isCard = [];
      for (let i = 0; i < 54; i++) { if (at.has(i)) isCard.push(true); isCard.push(false); }
      assert.equal(isCard.length, 60);
      assert.ok(spread(isCard, n) < 0.6, n + ' columns, seed ' + seed + ': ' + spread(isCard, n).toFixed(2));
    }
    // each column: shapes in turn; neighbours in a row never the same shape
    const shapes = S.tileShapes(Array(60).fill(false), n, 6);
    for (let cell = 0; cell < 60; cell++) {
      const above = cell - n;
      if (above >= 0) assert.equal(shapes[cell], (shapes[above] + 1) % 6, n + ' cell ' + cell);
      if (cell % n) assert.notEqual(shapes[cell], shapes[cell - 1], n + ' row neighbours ' + cell);
    }
  }
  // brand cards keep no shape and do not break their column's turn
  assert.deepEqual(S.tileShapes([false, true, false, false, false], 2, 6), [0, -1, 1, 1, 2]);
});

test('page numbers (STRONA-1): all up to 7 pages, otherwise first, last, current with neighbours and "…" gaps', () => {
  assert.deepEqual(S.pageLinks(1, 1), [1]);
  assert.deepEqual(S.pageLinks(1, 2), [1, 2]);
  assert.deepEqual(S.pageLinks(4, 7), [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(S.pageLinks(1, 10), [1, 2, 3, 4, 5, null, 10]);
  assert.deepEqual(S.pageLinks(4, 10), [1, 2, 3, 4, 5, null, 10]);
  assert.deepEqual(S.pageLinks(5, 10), [1, null, 4, 5, 6, null, 10]);
  assert.deepEqual(S.pageLinks(7, 10), [1, null, 6, 7, 8, 9, 10]);
  assert.deepEqual(S.pageLinks(10, 10), [1, null, 6, 7, 8, 9, 10]);
  for (let pages = 1; pages <= 30; pages++) {
    for (let page = 1; page <= pages; page++) {
      const links = S.pageLinks(page, pages);
      const nums = links.filter((x) => x !== null);
      const where = page + '/' + pages;
      // the current page, the first, the last and both neighbours are always there, in order, each once
      for (const want of [1, pages, page, Math.max(1, page - 1), Math.min(pages, page + 1)]) assert.ok(nums.includes(want), where + ' ' + want);
      assert.deepEqual(nums, [...nums].sort((a, b) => a - b), where);
      assert.equal(new Set(nums).size, nums.length, where);
      // a gap only where pages are left out (never a "…" for one page), at most 7 entries
      links.forEach((x, i) => { if (x === null) assert.ok(links[i + 1] - links[i - 1] > 2, where + ' gap'); });
      assert.ok(links.length <= 7, where + ' ' + links.length);
    }
  }
});

// fake collections as in data.js: 'a' 2 a page (Moloka), the others 1, 'e' at most 2 in the whole feed (NCE)
const PAGE_COLS = [{ id: 'a', moodPerPage: 2 }, { id: 'b', moodPerPage: 1 }, { id: 'c', moodPerPage: 1 }, { id: 'd', moodPerPage: 1 },
  { id: 'e', moodPerPage: 1, moodMax: 2 }];
const FEED2 = { perPage: 60, moodPages: 2 };

test('brand cards on a page (STRONA-1, FILIP 21:18/21:19): 2 a + 1 each other = 6 on pages 1 and 2, none from page 3', () => {
  const count = (plan) => plan.reduce((m, x) => { m[x.collection.id] = (m[x.collection.id] || 0) + 1; return m; }, {});
  for (const total of [12, 16, 20, 21, 30, 48, 49, 54, 55, 60, 66, 69, 71, 91, 96, 97, 108, 109, 150, 300]) {
    const sizes = pageCounts(total, PAGE_COLS, FEED2);
    const pages = sizes.length;
    for (const n of [2, 3, 4, 5]) {
      for (let seed = 1; seed <= 60; seed++) {
        const seen = {};
        for (let page = 1; page <= pages + 1; page++) {
          const plan = S.moodPagePlan(total, page, PAGE_COLS, n, seed, FEED2);
          const len = sizes[page - 1] || 0;
          const where = 'total ' + total + ' page ' + page + ' n ' + n + ' seed ' + seed;
          if (page > 2 || page > pages) { assert.deepEqual(plan, [], where + ': no cards from page 3'); continue; }
          // the composition of every page with cards, the short last one too
          if (len >= 12) assert.deepEqual(count(plan), { a: 2, b: 1, c: 1, d: 1, e: 1 }, where);
          else assert.equal(plan.length, Math.min(6, Math.floor(len / 2)), where + ' short page');
          // same seed = same page (going to page 2 and back); collections do not depend on the column count
          assert.deepEqual(S.moodPagePlan(total, page, PAGE_COLS, n, seed, FEED2), plan, where);
          assert.deepEqual(S.moodPagePlan(total, page, PAGE_COLS, 2, seed, FEED2).map((m) => m.collection), plan.map((m) => m.collection), where);
          // cards inside the page, in order, never before the first product; the same collection never twice in a row
          plan.forEach((m, b) => {
            assert.ok(m.before >= 1 && m.before < len, where + ' card ' + b + ' at ' + m.before);
            if (b) assert.ok(m.before > plan[b - 1].before, where + ' order');
            if (b) assert.notEqual(m.collection.id, plan[b - 1].collection.id, where + ' twice in a row');
          });
          // the LOSOWO-1 rule on every page: never next to each other, never in the same column or row as the card before
          // (from 21 products a page some layout always allows it, below that only the gap of 2 is sure)
          const cells = moodCells(plan);
          for (let b = 1; b < plan.length && len >= 12; b++) {
            assert.ok(plan[b].before - plan[b - 1].before >= 2, where + ' gap ' + b);
            if (len < 21) continue;
            assert.notEqual(cells[b] % n, cells[b - 1] % n, where + ' column ' + b);
            assert.notEqual(Math.floor(cells[b] / n), Math.floor(cells[b - 1] / n), where + ' row ' + b);
          }
          // k = the k-th card of the collection over the whole feed (page 2 goes on where page 1 stopped)
          for (const m of plan) {
            assert.equal(m.k, seen[m.collection.id] || 0, where + ' k ' + m.collection.id);
            seen[m.collection.id] = m.k + 1;
          }
        }
        // 'e' (NCE, moodMax 2) twice in the whole feed when page 2 has its 6 cards (54 + 12 products)
        if (total >= 66) assert.equal(seen.e, 2, 'total ' + total + ' seed ' + seed);
      }
    }
  }
  // moodMax over the whole feed: with 1 at most, the second page goes without it
  const capped = PAGE_COLS.map((c) => (c.id === 'e' ? { ...c, moodMax: 1 } : c));
  assert.equal(S.moodPagePlan(96, 1, capped, 3, 9, FEED2).filter((m) => m.collection.id === 'e').length, 1);
  assert.equal(S.moodPagePlan(96, 2, capped, 3, 9, FEED2).filter((m) => m.collection.id === 'e').length, 0);
  // moodPages from the data: 3 = cards on page 3 too, 0 = never
  assert.equal(S.moodPagePlan(150, 3, PAGE_COLS, 3, 9, { perPage: 48, moodPages: 3 }).length, 5, 'page 3: e is full');
  assert.deepEqual(S.moodPagePlan(150, 1, PAGE_COLS, 3, 9, { perPage: 48, moodPages: 0 }), []);
  assert.deepEqual(S.moodPagePlan(71, 1, [], 3, 9, FEED2), []);
  assert.deepEqual(S.moodPagePlan(1, 1, PAGE_COLS, 3, 9, FEED2), []);
  assert.deepEqual(S.moodPagePlan(71, 0, PAGE_COLS, 3, 9, FEED2), []);
});

test('brand cards are random per page load (LOSOWO-1 on every page): many layouts and orders, page 2 not a copy of page 1', () => {
  const layouts = new Set();
  const orders = new Set();
  let same = 0;
  let narrow = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const p1 = S.moodPagePlan(96, 1, PAGE_COLS, 5, seed, FEED2);
    const p2 = S.moodPagePlan(96, 2, PAGE_COLS, 5, seed, FEED2);
    layouts.add(p1.map((m) => m.before).join());
    orders.add(p1.map((m) => m.collection.id).join(''));
    if (p1.map((m) => m.before).join() === p2.map((m) => m.before).join()) same++;
    // the old fixed layout put every card in one column: now the cards spread over the columns (6 cards: mostly 3 or more)
    const columns = new Set(moodCells(p1).map((c) => c % 5)).size;
    assert.ok(columns >= 2, 'seed ' + seed + ' columns');
    if (columns < 3) narrow++;
  }
  assert.ok(narrow < 30, narrow + ' seeds with the cards in 2 columns');
  assert.ok(layouts.size > 250, layouts.size + ' layouts');
  assert.ok(orders.size > 60, orders.size + ' brand orders');
  assert.ok(same < 10, same + ' seeds with page 2 = page 1');
});

test('mood photos (NOTO-1): k-th card of a collection = its k-th photo, in turn', () => {
  // photos in turn; none = null (the card shows a frame)
  const c = { moodPhotos: ['x', 'y', 'z'] };
  assert.deepEqual([0, 1, 2, 3, 4].map((k) => S.moodPhoto(c, k)), ['x', 'y', 'z', 'x', 'y']);
  assert.equal(S.moodPhoto({ id: 'nce' }, 0), null);
  assert.equal(S.moodPhoto(c, -1), 'x');
});

// FILIP's campaign photos per brand: Moloka Noto (NOTO-1, 15:31), Success and Bergman (NOTO-2, 16:10), Trunique (NOTO-3, 16:27),
// NCE "Unsere Klassiker" (NCE-1, 20:14: one photo, only 2 cards in the feed); cards a page = STRONA-1 (FILIP 21:18)
const MOOD_PHOTOS = {
  moloka: { photos: 3, src: /^img\/mood\/moloka-noto-\d+\.jpg$/, perPage: 2 },
  success: { photos: 3, src: /^img\/mood\/success-[123]\.jpg$/, perPage: 1 },
  bergman: { photos: 3, src: /^img\/mood\/bergman-[123]-[a-z]+\.jpg$/, perPage: 1 },
  trunique: { photos: 3, src: /^img\/mood\/trunique-[123]\.jpg$/, perPage: 1 },
  nce: { photos: 1, src: /^img\/mood\/nce-unsere-klassiker\.jpg$/, max: 2, perPage: 1 }
};

test('mood cards in "Alle" with campaign photos (NOTO-1..3, NCE-1, STRONA-1): every brand, each card of a brand the next photo', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  // every collection has campaign photos now (NCE-1): no frame card left in the feed
  assert.deepEqual(D.COLLECTIONS.map((c) => c.id).sort(), Object.keys(MOOD_PHOTOS).sort());
  const total = D.PRODUCTS.length;
  const pages = S.feedPages(total, D.COLLECTIONS, D.FEED).length;
  assert.ok(pages >= 2, 'the real feed has 2 pages or more');
  for (const id of Object.keys(MOOD_PHOTOS)) {
    const want = MOOD_PHOTOS[id];
    const c = D.COLLECTIONS.find((x) => x.id === id);
    assert.equal(c.moodPhotos.length, want.photos, id);
    assert.equal(new Set(c.moodPhotos).size, want.photos, id + ' photos differ');
    assert.equal(c.moodMax, want.max, id + ' moodMax');
    assert.equal(c.moodPerPage, want.perPage, id + ' moodPerPage');
    for (const src of c.moodPhotos) {
      assert.match(src, want.src);
      const b = fs.readFileSync(path.join(__dirname, '..', 'app', src));
      assert.equal(b.toString('hex', 0, 3), 'ffd8ff', src + ' is a JPEG');
      // downscaled for the app (FILIP's originals are up to ~20 MB): a card is at most ~400 px wide on a 2x screen
      assert.ok(b.length < 150 * 1024, src + ' ' + b.length + ' bytes');
    }
    // the real feed, all its pages (cards only on 1 and 2): the brand's cards show its photos in order, page 2 goes on
    // with the next ones; Moloka 2 a page, the others 1, NCE exactly 2 in the whole feed
    for (let seed = 1; seed <= 50; seed++) {
      const perPage = [];
      for (let page = 1; page <= pages; page++) {
        perPage.push(S.moodPagePlan(total, page, D.COLLECTIONS, 5, seed, D.FEED).filter((m) => m.collection.id === id));
      }
      assert.deepEqual(perPage.map((x) => x.length), perPage.map((_, i) => (i < 2 ? want.perPage : 0)), id + ' seed ' + seed);
      const shown = [].concat(...perPage).map((m) => S.moodPhoto(m.collection, m.k));
      if (want.max) assert.equal(shown.length, want.max, id + ' seed ' + seed);
      const n = Math.min(shown.length, want.photos);
      assert.deepEqual(shown.slice(0, n), c.moodPhotos.slice(0, n), id + ' seed ' + seed);
    }
  }
});

test('pages in the app (STRONA-1): the feed shows one page, "Zurück 1 2 … Weiter" under it, p in the address', () => {
  const app = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'app', 'js', 'app.js'), 'utf8');
  assert.match(app, /var shown = list\.slice\(all\[page - 1\]\.start, all\[page - 1\]\.start \+ all\[page - 1\]\.count\);/);
  assert.match(app, /S\.feedPages\(list\.length, withCards\(\) \? D\.COLLECTIONS : \[\], D\.FEED\)/);
  // the tile shape comes from the grid (STRONA-2), on render and on a resize
  assert.equal(app.match(/S\.tileShapes\(/g).length, 2);
  assert.doesNotMatch(app, /RATIOS\[index/);
  assert.match(app, /var mood = showStrip && \{ total: list\.length, page: page \};/);
  assert.match(app, /masonry\(shown, mood, true\) \+ pager\(page, pages, base\)/);
  assert.match(app, /var page = S\.pageOf\(params\.p, /);
  // another search goes back to page 1; a page link scrolls to the top of the grid
  assert.match(app, /if \(page !== 1\) \{ page = 1; history\.replaceState\(history\.state, '', base\); \}/);
  assert.match(app, /if \(feed\) feed\.scrollIntoView\(\);/);
  assert.match(app, /'Zurück'/);
  assert.match(app, /'Weiter'/);
  // the brand cards come only from the page plan
  assert.deepEqual(app.match(/S\.mood\w+\(/g), ['S.moodPhoto(', 'S.moodLine(', 'S.moodPagePlan(']);
});

test('NCE tagline (NCE-1, FILIP 20:14): "Unsere Klassiker" instead of "Titan und Leichtigkeit"', () => {
  const nce = D.COLLECTIONS.find((c) => c.id === 'nce');
  assert.equal(nce.tagline, 'Unsere Klassiker');
  assert.ok(D.COLLECTIONS.every((c) => !/Leichtigkeit/.test(c.tagline)));
});

test('Bergman tagline (BERGMAN-5, P33 FILIP 20:22 "zmien na clipy"): about the clips, not the steel', () => {
  const bergman = D.COLLECTIONS.find((c) => c.id === 'bergman');
  assert.equal(bergman.tagline, 'Sonnenbrillen & Clip-Ons – Sonnenclip inklusive');
  assert.ok(D.COLLECTIONS.every((c) => !/Klare Linien|feiner Edelstahl/.test(c.tagline)));
});

test('mood card line (BERGMAN-5, FILIP 20:24): the photo\'s own line, else the collection tagline', () => {
  const c = { tagline: 'T', moodPhotos: ['x', 'y'], moodLines: { y: 'Y' } };
  assert.equal(S.moodLine(c, 'x'), 'T');
  assert.equal(S.moodLine(c, 'y'), 'Y');
  assert.equal(S.moodLine({ tagline: 'T' }, 'x'), 'T');
  assert.equal(S.moodLine(c, null), 'T');
  const bergman = D.COLLECTIONS.find((b) => b.id === 'bergman');
  assert.equal(S.moodLine(bergman, 'img/mood/bergman-1-sun.jpg'), 'Sonnenbrillen mit Stil');
  assert.equal(S.moodLine(bergman, 'img/mood/bergman-2-korrektion.jpg'), 'Sonnenbrillen & Clip-Ons – Sonnenclip inklusive');
  // every own line belongs to a photo of that collection (no line left for a photo that is gone)
  for (const col of D.COLLECTIONS) {
    for (const src of Object.keys(col.moodLines || {})) assert.ok(col.moodPhotos.includes(src), col.id + ' ' + src);
  }
  // the photo card's line comes from moodLine, not straight from collection.tagline
  const app = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'app', 'js', 'app.js'), 'utf8');
  assert.match(app, /esc\(S\.moodLine\(collection, photo\)\)/);
});

test('colour count on the home feed tile (FARBEN-1): "N Farben" from 2 colours, "1 Farbe" for one (P19)', () => {
  assert.equal(S.colorCountLabel({ colors: [{}, {}, {}] }), '3 Farben');
  assert.equal(S.colorCountLabel({ colors: [{}, {}] }), '2 Farben');
  assert.equal(S.colorCountLabel({ colors: [{}] }), '1 Farbe');
  assert.equal(S.colorCountLabel({ colors: [] }), '');
  assert.equal(S.colorCountLabel({}), '');
  for (const p of D.PRODUCTS) {
    assert.ok(p.colors.length >= 1, p.id);
    assert.equal(S.colorCountLabel(p), p.colors.length > 1 ? p.colors.length + ' Farben' : '1 Farbe', p.id);
  }
});

test('colour count only on the home feed (FILIP 19:12 "tylko na tej glownej stronie"), not Neu / Favoriten / product page', () => {
  const app = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'app', 'js', 'app.js'), 'utf8');
  const calls = app.match(/masonry\([^)]*\)/g).filter((c) => !c.startsWith('masonry(products'));
  assert.deepEqual(calls, ['masonry(shown, mood, true)', 'masonry(list, false)', 'masonry(list, false)']);
  assert.equal((app.match(/colorCountLabel/g) || []).length, 1, 'used once, in the feed tile');
});

test('clip-on frames (CLIP-1, FILIP 12:26 / 12:33): the models with "mit Sonnenclip" photos, CLIP-ON badge after NEU', () => {
  const clip = D.PRODUCTS.filter((p) => p.clipOn).map((p) => p.id);
  // SUCCESS-2: the four "Magnetclip" models of moonlight.pl page 5 (FILIP 16:21); SUCCESS-3: three more on page 8
  assert.deepEqual(clip, ['mc-2625', 'mc-2624', 'mc-2623', 'mc-2622', 'mc-2621', 'cp-11',
    // MOLOKA-11: the two Zorella OMB models come with "front clip" photos like MC2621-MC2625 (taken off the site, still in the app)
    'omb-864211', 'omb-854204',
    // SUCCESS-5: the 7 new "Magnetclip" models at the top of Success
    'cla-xs-7580', 'ema-xs-6781', 'gna-xs-6782', 'eaa-xs-6783', 'kl-xs-7614', 'je-bis-6779', 'hfa-bis-6780',
    'gln-xs-6731', 'cn-xs-6728', 'ga-xs-6729', 'dw-xs-6730',
    'gka-xs-6675', 'dza-xs-6672', 'gpa-xs-6674',
    // BERGMAN-4 (FILIP 19:37 "te wszystkie clipy"): every model of bergman.pl/clip-all-pl
    ...D.PRODUCTS.filter((p) => p.collection === 'bergman' && !p.sun).map((p) => p.id)]);
  // clipOn comes from the photos alone: a model is clip-on exactly when one of its photos shows the sun clip
  for (const p of D.PRODUCTS) {
    const clipPhoto = p.colors.some((c) => (c.photos || []).some((ph) => /-clip\.jpg$/.test(ph.src) && / mit Sonnenclip$/.test(ph.alt)));
    assert.equal(!!p.clipOn, clipPhoto, p.id);
  }
  assert.deepEqual(S.productBadges({ isNew: true, clipOn: true }), [{ label: 'Neu', cls: '' }, { label: 'Clip-on', cls: 'tag--clip' }]);
  assert.deepEqual(S.productBadges({ clipOn: true }), [{ label: 'Clip-on', cls: 'tag--clip' }]);
  assert.deepEqual(S.productBadges({ isNew: true }), [{ label: 'Neu', cls: '' }]);
  assert.deepEqual(S.productBadges({}), []);
});

test('clip-on spec row "Sonnenclip: inklusive" (FILIP 12:33) only for clip-on frames, never an empty row; no "Sonnenbrille" for them', () => {
  assert.deepEqual(S.extraSpecs({ clipOn: true }), [{ label: 'Sonnenclip', value: 'inklusive' }]);
  assert.deepEqual(S.extraSpecs({}), []);
  // BERGMAN-4 (FILIP 19:38): the night-driving clip costs extra, a second row only where the site sells it
  assert.deepEqual(S.extraSpecs({ clipOn: true, nightClip: true }), [{ label: 'Sonnenclip', value: 'inklusive' },
    { label: 'Nachtfahrclip', value: 'gegen Aufpreis' }]);
  for (const p of D.PRODUCTS) assert.equal(S.extraSpecs(p).length, (p.clipOn ? 1 : 0) + (p.nightClip ? 1 : 0), p.id);
  for (const p of D.PRODUCTS) if (p.nightClip) assert.ok(p.clipOn && p.collection === 'bergman', p.id + ' night clip only on Bergman clip-on frames');
  // the manufacturer types MC2621-MC2625 "sunglasses"; they are prescription frames with a clip
  assert.deepEqual(D.PRODUCTS.filter((p) => p.sun && p.collection === 'moloka').map((p) => p.id), ['mc-2625', 'mc-2624', 'mc-2623', 'mc-2622', 'mc-2621',
    'omb-864211', 'omb-854204']);
  assert.equal(S.sunLabel({ sun: true, clipOn: true }), '');
  assert.equal(S.sunLabel({ sun: true }), 'Sonnenbrille');
  assert.equal(S.sunLabel({}), '');
  const app = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'app', 'js', 'app.js'), 'utf8');
  assert.ok(!/Sonnenbrille/.test(app), 'the label comes from S.sunLabel only');
  assert.ok(!/class="tag">Neu/.test(app), 'badges come from S.productBadges only');
});

// JPEG width / height from its SOF marker (no image library on this station)
function jpegSize(buf) {
  let i = 2;
  while (i + 9 < buf.length && buf[i] === 0xff) {
    const marker = buf[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { w: buf.readUInt16BE(i + 7), h: buf.readUInt16BE(i + 5) };
    }
    i += 2 + buf.readUInt16BE(i + 2);
  }
  return null;
}

test('thumbnails (MINI-1, D19a, D26, CLIP-2): the first photo of every colour and the clip photo of a clip-on colour have a smaller JPEG copy, long side 600 px, the other views none, and no thumbnail is left over', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const APP = path.join(__dirname, '..', 'app');
  const colours = D.PRODUCTS.flatMap((p) => p.colors.filter((c) => c.photos).map((c) => ({ c, clipOn: p.clipOn })));
  assert.ok(colours.length > 200, 'the real models have photos');
  // D26: tiles, Neu, swatches and cart lines only show photos[0]; the gallery loads the full photos, so other views get no thumbnail.
  // CLIP-2: a clip-on model's tile slides to photos[1], the colour's first clip photo (every colour of a clip-on model has one there)
  const clipPhotos = [];
  for (const { c, clipOn } of colours) {
    const small = clipOn ? 2 : 1;
    if (clipOn) {
      assert.match(c.photos[1].src, /-clip\.jpg$/, c.photos[1].src + ': the second photo of a clip-on colour is its clip photo');
      clipPhotos.push(c.photos[1]);
    }
    for (const photo of c.photos.slice(small)) assert.equal(photo.thumb, undefined, photo.src + ': no thumbnail');
  }
  assert.equal(clipPhotos.length, 159, 'clip photos with a thumbnail (73 clip-on models, 159 colours)');
  const photos = colours.map(({ c }) => c.photos[0]).concat(clipPhotos);
  for (const photo of photos) {
    assert.equal(photo.thumb, photo.src.replace('img/products/', 'img/products/thumbs/'), photo.src + ': thumbnail next to it');
    const full = fs.readFileSync(path.join(APP, photo.src));
    const small = fs.readFileSync(path.join(APP, photo.thumb));
    const fs1 = jpegSize(full);
    const fs2 = jpegSize(small);
    assert.ok(fs2, photo.thumb + ' is a JPEG');
    assert.equal(Math.max(fs2.w, fs2.h), Math.min(600, Math.max(fs1.w, fs1.h)), photo.thumb + ' long side');
    // same shape as the full photo (photoFit / FOTO-2 scales both the same way)
    assert.ok(Math.abs(fs2.w / fs2.h - fs1.w / fs1.h) < 0.01, photo.thumb + ' aspect');
    assert.ok(small.length < full.length, photo.thumb + ' smaller than the photo');
  }
  const wanted = new Set(photos.map((p) => path.basename(p.thumb)));
  assert.deepEqual(fs.readdirSync(path.join(APP, 'img', 'products', 'thumbs')).filter((f) => !wanted.has(f)), []);
});

test('thumbnails are used by tiles, the Neu strip, swatches and cart lines; the product gallery shows the full photo', () => {
  const app = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'app', 'js', 'app.js'), 'utf8');
  // product photo URLs only through thumbSrc() or the explicit full photo (gallery, product page with one photo)
  assert.deepEqual(app.match(/\bphotos?(\[0\])?\.(src|thumb)\b/g), ['photo.thumb', 'photo.src', 'photo.src', 'photo.src']);
  assert.match(app, /src="' \+ esc\(full \? photo\.src : thumbSrc\(photo\)\)/);
  assert.match(app, /if \(photos\.length < 2\) return picture\(product, color\.key, true\);/);
  assert.match(app, /<div class="gallery__shot"><img src="' \+ esc\(photo\.src\)/);
  assert.match(app, /swatch__pic"><img src="' \+ esc\(thumbSrc\(c\.photos\[0\]\)\)/);
  // every other picture() call (feed tile, mood card, Neu strip, cart line) takes the thumbnail
  assert.deepEqual(app.match(/picture\([^)]*\)/g), ['picture(product, colorKey, full)', 'picture(product, color.key, true)',
    'picture(product)', 'picture(own[0])', 'picture(p)', 'picture(p, color.key)']);
});

test('clip slide (CLIP-2, FILIP 2026-12-04 21:26/21:27): every clip-on tile slides to the clip photo of its colour, on a computer on hover, on a phone every 3 s', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  // data: all 73 clip-on models of the three brands, nothing else
  const clipOn = D.PRODUCTS.filter((p) => p.clipOn);
  assert.equal(clipOn.length, 73);
  for (const p of D.PRODUCTS) {
    const photo = S.clipSlidePhoto(p);
    if (!p.clipOn) { assert.equal(photo, null, p.id); continue; }
    assert.equal(photo, S.firstAvailableColor(p).photos[1], p.id + ': the clip photo of the colour the tile shows');
    assert.match(photo.src, /-clip\.jpg$/, p.id);
    assert.ok(photo.thumb, p.id + ': with a thumbnail');
  }
  assert.deepEqual([...new Set(clipOn.map((p) => p.collection))].sort(), ['bergman', 'moloka', 'success']);
  // a clip-on model whose first colours are out slides to the clip photo of its first orderable one; no thumbnail = no slide
  const ph = (n) => ({ src: n + '.jpg', thumb: 't/' + n + '.jpg' });
  const fake = { clipOn: true, colors: [{ stock: 'out', photos: [ph('a'), ph('a-clip')] }, { stock: 'in', photos: [ph('b'), ph('b-clip')] }] };
  assert.equal(S.clipSlidePhoto(fake).src, 'b-clip.jpg');
  assert.equal(S.clipSlidePhoto({ clipOn: true, colors: [{ stock: 'in', photos: [ph('c'), { src: 'c-clip.jpg' }] }] }), null);
  assert.equal(S.clipSlidePhoto({ clipOn: true, colors: [{ stock: 'in', hex: '#000' }] }), null);

  const app = fs.readFileSync(path.join(__dirname, '..', 'app', 'js', 'app.js'), 'utf8');
  // the tile: a second photo (thumbnail, same scale, not lazy, hidden from a screen reader) only for a clip-on model
  assert.match(app, /var clip = S\.clipSlidePhoto\(product\);/);
  assert.match(app, /'<a class="tile__img' \+ \(clip \? ' tile__img--clip' : ''\) \+ '"/);
  assert.match(app, /picture\(product\) \+ \(clip \? clipPhoto\(product, clip\) : ''\)/);
  const clipImg = app.slice(app.indexOf('function clipPhoto('), app.indexOf('var clipSlides'));
  assert.match(clipImg, /class="frame photo photo--clip" src="' \+ esc\(thumbSrc\(photo\)\)/);
  assert.match(clipImg, /alt="" aria-hidden="true"' \+\s+scaleAttr\(product, 4 \/ 3, true\)/);
  assert.doesNotMatch(clipImg, /loading=/);
  // the phone: ONE timer of 3 s for all tiles on screen, stopped with none on screen or a hidden page, a fresh start on every render
  assert.equal((app.match(/setInterval\(/g) || []).length, 1);
  assert.match(app, /clipSlides\.timer = setInterval\(clipTick, 3000\)/);
  assert.match(app, /var run = clipSlides\.visible\.length > 0 && !document\.hidden;/);
  assert.match(app, /if \(clipSlides\.io\) clipSlides\.io\.disconnect\(\);/);
  assert.match(app, /if \(!matchMedia\('\(hover: none\)'\)\.matches \|\| matchMedia\('\(prefers-reduced-motion: reduce\)'\)\.matches\) return;/);
  assert.match(app, /document\.addEventListener\('visibilitychange', clipTimer\);/);
  assert.equal((app.match(/startClipSlides\(\);/g) || []).length, 2, 'after every route and every feed render (search)');
  assert.match(app, /matchMedia\('\(hover: hover\) and \(prefers-reduced-motion: no-preference\)'\)/);

  const css = fs.readFileSync(path.join(__dirname, '..', 'app', 'css', 'app.css'), 'utf8');
  const base = css.slice(0, css.indexOf('@media'));
  assert.match(base, /\.tile__img:hover \.frame:not\(\.photo--clip\) \{ transform: scale\(1\.04\); \}/);
  assert.match(base, /\.tile__img--clip > \.photo \{ grid-area: 1 \/ 1; \}/);
  assert.match(base, /\.tile__img \.frame \{ width: 100%; transition: transform \.4s ease, translate \.4s ease; \}/);
  // "translate", not transform: a photo's own "scale" (FOTO-2, below 1 for Bergman and Success) would shrink a transform's distance
  // and the frame sliding out drops the hover zoom, or 1.04 of it would stay in the tile (seen on Moloka, scale 1)
  assert.deepEqual(base.slice(base.indexOf('.tile__img--clip > .photo {'), base.indexOf('.tile__meta {')).match(/transform[^;]*;/g), ['transform: none;']);
  assert.match(base, /\.tile__img--clip > \.photo--clip \{ translate: calc\(100% \+ 18px\) 0; \}/);
  assert.match(base, /\.tile__img--clip\.is-clip > \.photo:not\(\.photo--clip\),\n\.hover-clip \.tile__img--clip:hover > \.photo:not\(\.photo--clip\) \{ translate: calc\(-100% - 18px\) 0; transform: none; \}/);
  assert.match(base, /\.tile__img--clip\.is-clip > \.photo--clip,\n\.hover-clip \.tile__img--clip:hover > \.photo--clip \{ translate: none; \}/);
  // the slide distance = the tile padding
  assert.match(base, /\.tile__img \{[^}]*padding: 18px;/);
});

test('photo counter (SWIPE-1, text P28 FILIP 14:59): "1 / 2" on the product gallery, nothing for a single photo', () => {
  assert.equal(S.photoCounter(0, 2), '1 / 2');
  assert.equal(S.photoCounter(1, 2), '2 / 2');
  assert.equal(S.photoCounter(2, 5), '3 / 5');
  assert.equal(S.photoCounter(0, 1), '');
  assert.equal(S.photoCounter(0, 0), '');
  const app = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'app', 'js', 'app.js'), 'utf8');
  // the counter lives in the gallery only (2+ photos), starts at the first photo and follows the shown photo
  assert.match(app, /<button class="counter" data-next aria-label="Nächstes Bild">' \+ cameraSvg\(\) \+/);
  assert.match(app, /'<span class="counter__text">' \+ S\.photoCounter\(0, photos\.length\) \+ '<\/span><\/button>'/);
  assert.match(app, /counter\.querySelector\('\.counter__text'\)\.textContent = S\.photoCounter\(shotIndex, dots\.length\);/);
  assert.equal((app.match(/class="counter"/g) || []).length, 1, 'one counter, in gallery()');
  // a click on the counter shows the next photo, after the last one the first
  assert.match(app, /var to = dot \? Number\(dot\.getAttribute\('data-shot'\)\) : \(shotIndex \+ 1\) % count;/);
  // the flash only on a photo change (the scroll handler), never on a re-render
  assert.equal((app.match(/classList\.add\('flash'\)/g) || []).length, 1);
  assert.ok(!/ von ' \+ photos/.test(app.replace(/aria-label="Bild ' \+ \(i \+ 1\) \+ ' von ' \+ photos\.length/, '')), 'counter text only from S.photoCounter');
  const css = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'app', 'css', 'app.css'), 'utf8');
  // CLIP-ON look: white, 1px black outline, same type as the badges
  assert.match(css, /\.counter \{[^}]*background: #fff;[^}]*border: 1px solid var\(--ink\);[^}]*font-size: 10\.5px;[^}]*letter-spacing: \.12em;[^}]*text-transform: uppercase;/);
  assert.match(css, /\.counter\.flash \{ animation: flash \.5s ease-out; \}/);
});

// A browser tab's session history as the HTML spec runs it for fragment navigation, driving the app's two handlers the
// way app.js wires them: popstate -> S.restoredDepth, hashchange (and the first load) -> route() = S.routeDepth + replaceState.
function tab(firstHash, entriesBefore) {
  const h = { entries: [], i: -1, depth: -1 };
  for (let k = 0; k < (entriesBefore || 0); k++) h.entries.push({ hash: 'other-site-' + k, state: null, app: false });
  h.i = h.entries.length - 1;
  function route() {
    h.depth = S.routeDepth(h.entries[h.i].state, h.depth);
    const st = h.entries[h.i].state;
    if (!st || st.depth !== h.depth) h.entries[h.i].state = { depth: h.depth };
  }
  h.load = (hash) => { h.entries.splice(h.i + 1); h.entries.push({ hash, state: null, app: true }); h.i++; h.depth = -1; route(); };
  // a link / location.hash = ... : new entry (state null), popstate then hashchange
  h.go = (hash) => {
    h.entries.splice(h.i + 1);
    h.entries.push({ hash, state: null, app: true });
    h.i++;
    h.depth = S.restoredDepth(null, h.depth);
    route();
  };
  // history.replaceState(history.state, '', base): new hash, same entry, no event
  h.replaceHash = (hash) => { h.entries[h.i].hash = hash; };
  // back / forward by n: popstate always, hashchange only when the hash differs
  h.travel = (n) => {
    const from = h.entries[h.i].hash;
    h.i += n;
    const e = h.entries[h.i];
    if (!e.app) return 'left the app';
    h.depth = S.restoredDepth(e.state, h.depth);
    if (e.hash !== from) route();
    return e.hash;
  };
  h.zurueck = () => (S.canGoBack(h.depth) ? h.travel(-1) : 'fallback');
  return h;
}

test('Zurück (D1 / D38a): the depth in history.state counts only entries of this app', () => {
  // entered from another site straight on a product: no step back (history.length would be 2)
  let t = tab();
  t.load('#/p/mc-2622');
  assert.equal(t.depth, 0);
  assert.equal(S.canGoBack(t.depth), false);
  t = tab('', 3);
  t.load('#/p/mc-2622');
  assert.equal(t.zurueck(), 'fallback', 'three pages of another site before the app do not count');
  // start -> collection -> product: two steps back, then none
  t.go('#/start');
  t.go('#/start?c=moloka');
  assert.equal(t.depth, 2);
  assert.equal(t.zurueck(), '#/start');
  assert.equal(t.depth, 1);
  assert.equal(t.zurueck(), '#/p/mc-2622');
  assert.equal(t.zurueck(), 'fallback');
  // browser forward gets the stored depth back
  assert.equal(t.travel(2), '#/start?c=moloka');
  assert.equal(t.depth, 2);
  // a reload keeps the entries' states: route() of the new page load reads the stored depth
  t.depth = -1;
  t.travel(0);
  assert.equal(S.routeDepth(t.entries[t.i].state, -1), 2);
});

test('D38a: S2 example - same-hash neighbours after a search and the browser back button no longer let Zurück leave the app', () => {
  const t = tab('', 2);
  t.load('#/p/P');                   // link from outside on product P
  t.go('#/start?c=moloka');          // Zurück fallback: collection C
  t.go('#/start?c=moloka&p=2');      // page 2
  t.replaceHash('#/start?c=moloka'); // a search on page 2: replaceState to the base, no hashchange
  t.go('#/p/Q');                     // product Q
  assert.equal(t.zurueck(), '#/start?c=moloka');
  assert.equal(t.travel(-1), '#/start?c=moloka', 'browser back to the same hash: popstate only');
  assert.equal(t.travel(-1), '#/p/P');
  assert.equal(t.depth, 0);
  assert.equal(t.zurueck(), 'fallback', 'on P Zurück stays in the app (the old trail said true here and left it)');
  // stored states are whole numbers >= 0; anything else counts as a new entry
  assert.equal(S.routeDepth({ depth: -1 }, 4), 5);
  assert.equal(S.routeDepth({ depth: 1.5 }, 4), 5);
  assert.equal(S.routeDepth({ other: 1 }, 4), 5);
  assert.equal(S.restoredDepth(null, 4), 4);
  assert.equal(S.restoredDepth({ depth: 0 }, 4), 0);
});

test('Zurück (D1 / D38a): app.js asks the depth, never history.length (it counts pages before the app)', () => {
  const app = require('node:fs').readFileSync(require('node:path').resolve(__dirname, '../app/js/app.js'), 'utf8');
  assert.equal(/history\.length/.test(app), false);
  assert.equal(/trail/.test(app), false, 'the old hash trail is gone');
  assert.equal((app.match(/S\.canGoBack\(depth\) \? history\.back\(\)/g) || []).length, 1, 'return after Anmelden');
  assert.equal((app.match(/if \(S\.canGoBack\(depth\)\) history\.back\(\);/g) || []).length, 1, 'Zurück button');
  assert.equal((app.match(/depth = S\.routeDepth\(history\.state, depth\);\n\s*if \(!history\.state \|\| history\.state\.depth !== depth\) history\.replaceState\(\{ depth: depth \}, ''\);/g) || []).length, 1, 'route() stores the depth');
  assert.match(app, /window\.addEventListener\('popstate', function \(\) \{ depth = S\.restoredDepth\(history\.state, depth\); \}\);/);
  // every other replaceState keeps the entry's state (the search on page 2+)
  assert.deepEqual(app.match(/history\.replaceState\([^,]*/g), ['history.replaceState(history.state', 'history.replaceState({ depth: depth }']);
});

test('page links (D27b): only a plain main-button click changes the route here and scrolls to the grid', () => {
  const click = (o) => Object.assign({ button: 0, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false }, o);
  assert.equal(S.sameTabClick(click({})), true);
  assert.equal(S.sameTabClick(click({ ctrlKey: true })), false, 'Ctrl = new tab');
  assert.equal(S.sameTabClick(click({ metaKey: true })), false, 'Cmd = new tab (Mac)');
  assert.equal(S.sameTabClick(click({ shiftKey: true })), false, 'Shift = new window');
  assert.equal(S.sameTabClick(click({ altKey: true })), false, 'Alt = download');
  assert.equal(S.sameTabClick(click({ button: 1 })), false, 'middle button = new tab');
  const app = require('node:fs').readFileSync(require('node:path').resolve(__dirname, '../app/js/app.js'), 'utf8');
  assert.equal((app.match(/if \(e\.target\.closest\('\[data-pager\]'\) && S\.sameTabClick\(e\)\) toFeed = true;/g) || []).length, 1);
  assert.equal((app.match(/toFeed = true/g) || []).length, 1, 'no other place sets toFeed');
});

// DLUG-J (D48): Favoriten "Alle in den Warenkorb" counts what really went into the cart
test('cartAddFavorites: all models orderable -> all added, none skipped', () => {
  const r = S.cartAddFavorites([], [S.findProduct(D.PRODUCTS, 'k-2625'), S.findProduct(D.PRODUCTS, 'z-02')]);
  assert.equal(r.added, 2);
  assert.equal(r.skipped, 0);
  assert.equal(r.cart.length, 2);
});

test('cartAddFavorites: a model whose first colour is out but a later one is available is added in that colour', () => {
  const p = S.findProduct(D.PRODUCTS, 'k-2625');
  assert.equal(p.colors[0].stock, 'out');
  const r = S.cartAddFavorites([], [p]);
  assert.equal(r.added, 1);
  assert.equal(r.skipped, 0);
  assert.deepEqual(r.cart, [{ productId: 'k-2625', color: S.firstAvailableColor(p).key, qty: 1 }]);
  assert.notEqual(r.cart[0].color, p.colors[0].key);
});

test('cartAddFavorites: fully unavailable models are skipped, the cart stays as it was', () => {
  const cart = [{ productId: 'mk-101', color: 'havana', qty: 2 }];
  const out = ['mg-39304', 'ap-6'].map((id) => S.findProduct(D.PRODUCTS, id));
  out.forEach((p) => assert.ok(p.colors.every((c) => c.stock === 'out')));
  const none = S.cartAddFavorites(cart, out);
  assert.equal(none.added, 0);
  assert.equal(none.skipped, 2);
  assert.deepEqual(none.cart, cart);
  const mixed = S.cartAddFavorites(cart, out.concat([S.findProduct(D.PRODUCTS, 'z-02')]));
  assert.equal(mixed.added, 1);
  assert.equal(mixed.skipped, 2);
  assert.equal(mixed.cart.length, 2);
  assert.equal(cart.length, 1);
});

test('Favoriten "Alle in den Warenkorb" toast says what happened (app.js wiring)', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '../app/js/app.js'), 'utf8');
  assert.match(src, /S\.cartAddFavorites\(state\.cart, list\)/);
  assert.match(src, /'Keine Fassung verfügbar'/);
  assert.match(src, /' nicht verfügbar'/);
});
