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
  assert.deepEqual(S.filterProducts(D.PRODUCTS, null, '  titan ', false).map((p) => p.collection).filter((c) => c !== 'nce'), []);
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

test('product photos: real Moloka models (MM2629 first, colours C1-C6) have photos in app/ as JPEGs, sizes are optional', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  assert.equal(D.PRODUCTS[0].id, 'mm-2629');
  assert.equal(S.filterProducts(D.PRODUCTS, 'moloka', '', false)[0].id, 'mm-2629');
  assert.equal(S.filterProducts(D.PRODUCTS, null, '', true)[0].id, 'mm-2629');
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
  assert.equal(moloka.length, 55);
  // MOLOKA-6 (FILIP 2026-11-29 13:56): 20 more + MR01-MR06 (P14 "Tak dodaj", PNG converted), newest first = the manufacturer's site order (import-moloka refuses another)
  assert.deepEqual(moloka.map((p) => p.id), ['mm-2629', 'mm-2628', 'mm-2627', 'mr-05', 'mr-06', 'mr-04', 'mr-03', 'mr-01', 'mm-2626', 'mm-2625', 'mm-2624', 'mm-2623', 'mm-2622',
    'mm-2621', 'mm-2620', 'mm-2619', 'mm-2618', 'mm-2617', 'mm-2616', 'mm-2615', 'mm-2614', 'mm-2613', 'mm-2608', 'aj-8', 'ag-18-1',
    'ap-14-1', 'ap-5-1', 'k-2624', 'k-2623', 'k-2622', 'k-2621', 'k-2620',
    // MOLOKA-7 (FILIP 2026-11-29 17:15, P16 "kolejne 20 wg strony"): the next 20 not yet in the app, in site order
    'k-2619', 'k-2618', 'k-2617', 'k-2616', 'k-2615', 'k-2626', 'k-2625', 'rsd-6018', 'rsd-6015', 'rsd-6014', 'rsd-6013', 'rsd-6012',
    'rsd-6011', 'rsd-6010', 'z-06', 'z-05', 'z-04', 'z-02', 'z-01', 'mm-2612', 'mm-2611', 'mm-2602', 'mm-2432']);
  // MM2613 C1 has no measurements on the site, C2 and C3 do: the model takes them
  assert.deepEqual(moloka.find((p) => p.id === 'mm-2613').size, { lens: 55, bridge: 22, temple: 145 });
  // MOLOKA-7: colour pages that disagree are settled in moloka-models.json - K2617 two pages of three,
  // MM2612 (1:1, C1 53-19-140, C3 53-16-145) = the C1 page, FILIP 2026-11-29 17:59 (P18, MOLOKA-7a)
  assert.deepEqual(moloka.find((p) => p.id === 'k-2617').size, { lens: 52, bridge: 19, temple: 145 });
  assert.deepEqual(moloka.find((p) => p.id === 'mm-2612').size, { lens: 53, bridge: 19, temple: 140 });
  assert.deepEqual(withPhotos, moloka.flatMap((p) => p.colors.map((c) => p.id + '/' + c.key)));
  // FILIP 2026-11-28/29: SATURA (P8) and 51-20-140; now with all six colours, so C6 is no longer in the name,
  // KOLORY-2 (FILIP 2026-11-29 15:20): C6 no longer first (it was only his first upload), colours C1-C6, front first
  assert.equal(D.PRODUCTS[0].name, 'SATURA MM2629');
  assert.deepEqual(D.PRODUCTS[0].size, { lens: 51, bridge: 20, temple: 140 });
  assert.deepEqual(D.PRODUCTS[0].colors.map((c) => c.key), ['c1', 'c2', 'c3', 'c4', 'c5', 'c6']);
  assert.equal(D.PRODUCTS[0].colors[0].photos[0].src, 'img/products/mm2629-c1-front.jpg');
  // every real model lists its colours in number order (C1, C2, ... C10), none moved to the front
  const colourNo = (c) => Number(c.name.slice(1));
  for (const p of moloka) {
    const nos = p.colors.map(colourNo);
    assert.deepEqual(nos, nos.slice().sort((a, b) => a - b), p.id + ' colours in number order');
  }
  for (const p of moloka) for (const c of p.colors) assert.match(c.photos[0].src, /-front.jpg$/, p.id + ' ' + c.key + ' front first');
});

test('lines: Moloka has sub-collections (FILIP 2026-11-29), every line has models and filters its feed', () => {
  const moloka = D.COLLECTIONS.find((c) => c.id === 'moloka');
  assert.deepEqual(moloka.lines.map((l) => l.name), ['Satura', 'Premium Size', 'Essence', 'Hypnotize', 'Kanza', 'Zorella']);
  for (const c of D.COLLECTIONS) if (c.id !== 'moloka') assert.equal(c.lines, undefined, c.id + ' has no lines yet');
  for (const p of D.PRODUCTS) {
    if (p.line == null) continue;
    const c = D.COLLECTIONS.find((x) => x.id === p.collection);
    assert.ok(c.lines && c.lines.some((l) => l.id === p.line), p.id + ' line belongs to its collection');
  }
  const ids = (list) => list.map((p) => p.id);
  for (const l of moloka.lines) assert.ok(S.filterProducts(D.PRODUCTS, 'moloka', '', false, l.id).length > 0, l.id + ' has models');
  assert.deepEqual(ids(S.filterProducts(D.PRODUCTS, 'moloka', '', false, 'satura')), ['mm-2629', 'mm-2626', 'mm-2623', 'mm-2622',
    'mm-2621', 'mm-2620', 'mm-2613', 'mm-2608', 'aj-8', 'ag-18-1', 'ap-14-1', 'ap-5-1', 'mm-2612', 'mm-2611']);
  assert.deepEqual(ids(S.filterProducts(D.PRODUCTS, 'moloka', '', false, 'kanza')), ['k-2624', 'k-2623', 'k-2622', 'k-2621', 'k-2620',
    'k-2619', 'k-2618', 'k-2617', 'k-2616', 'k-2615', 'k-2626', 'k-2625']);
  // no line = the whole brand, models without a line (MOLOKA MM2628) included
  assert.equal(S.filterProducts(D.PRODUCTS, 'moloka', '', false).length, 55);
  const zorella = ['rsd-6018', 'rsd-6015', 'rsd-6014', 'rsd-6013', 'rsd-6012', 'rsd-6011', 'rsd-6010', 'z-06', 'z-05', 'z-04', 'z-02', 'z-01'];
  assert.deepEqual(ids(S.filterProducts(D.PRODUCTS, 'moloka', 'zorella', false)), zorella);
  assert.deepEqual(ids(S.filterProducts(D.PRODUCTS, 'moloka', '', false, 'zorella')), zorella);
});

test('materials: acetate frames say "Acetat" everywhere, never "Kunststoff" (FILIP 2026-11-29)', () => {
  for (const p of D.PRODUCTS) assert.doesNotMatch(p.material, /Kunststoff|Azetat/, p.id + ' material');
  const moloka = D.PRODUCTS.filter((p) => p.collection === 'moloka');
  assert.ok(moloka.some((p) => p.material === 'Acetat'), 'a Moloka model in acetate');
  assert.ok(moloka.some((p) => p.material === 'Metall / Acetat'), 'a Moloka model in metal and acetate');
  // search finds the new word
  assert.ok(S.filterProducts(D.PRODUCTS, null, 'acetat', false).some((p) => p.collection === 'moloka'));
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
  // every model with photos that are not square has photoFit, and its aspect is the real one
  for (const p of D.PRODUCTS) {
    for (const c of p.colors) {
      for (const photo of c.photos || []) {
        const a = Math.round(100 * jpegAspect(path.join(__dirname, '..', 'app', photo.src))) / 100;
        if (a !== 1 || p.photoFit) assert.equal(p.photoFit && p.photoFit.aspect, a, photo.src + ' aspect ' + a + ' needs photoFit');
      }
    }
  }
  assert.deepEqual(D.PRODUCTS.filter((p) => p.photoFit).map((p) => p.id), ['mr-05', 'mr-06', 'mr-04', 'mr-03', 'mr-01', 'rsd-6018',
    'rsd-6015', 'rsd-6014', 'rsd-6013', 'rsd-6012', 'rsd-6011', 'rsd-6010', 'z-06', 'z-05', 'z-04', 'z-02', 'z-01', 'mm-2432']);
  // MOLOKA-7: Z01-Z06 are 3:2 PNGs on the site (JPEG in the app) with little margin, so they are scaled down a little
  assert.deepEqual(S.findProduct(D.PRODUCTS, 'z-05').photoFit, { frame: 0.928, aspect: 1.5 });
  assert.ok(S.photoScale(S.findProduct(D.PRODUCTS, 'z-05'), 1, false) < 1, 'Z05 in a square box');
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

test('mood cards in "Alle" (LOSOWO-1, FILIP 17:11): random places per seed, never in one line, one card per 4 products', () => {
  const cols = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }, { id: 'e' }];
  const layouts = new Set();
  const orders = new Set();
  for (const count of [2, 5, 20, 51, 52, 53, 54, 120]) {
    for (const n of [2, 3, 4, 5]) {
      for (let seed = 1; seed <= 300; seed++) {
        const plan = S.moodPlan(count, cols, n, S.seededRandom(seed));
        const where = 'count ' + count + ' n ' + n + ' seed ' + seed;
        // as many cards as the fixed layout before (product 1, 5, 9 ...), each one inside its block of 4
        assert.equal(plan.length, Math.floor((count - 2) / 4) + 1, where);
        plan.forEach((m, b) => {
          assert.ok(m.before >= 4 * b + 1 && m.before <= 4 * b + 4 && m.before < count, where + ' card ' + b);
        });
        // collections in turn after a random order: card b = order[b % 5], k-th card of a collection = k
        plan.forEach((m, b) => {
          assert.equal(m.collection, plan[b % cols.length].collection, where);
          assert.equal(m.k, Math.floor(b / cols.length), where);
        });
        assert.equal(new Set(plan.slice(0, cols.length).map((m) => m.collection)).size, Math.min(plan.length, cols.length), where);
        // never next to each other and never in the same column or row as the card before
        // (only a short last block may not allow it: then fewer than 4 products follow the card before)
        const cells = moodCells(plan);
        for (let b = 1; b < plan.length; b++) {
          if (4 * b + 4 >= count) continue;
          assert.ok(plan[b].before - plan[b - 1].before >= 2, where + ' gap ' + b);
          assert.notEqual(cells[b] % n, cells[b - 1] % n, where + ' column ' + b);
          assert.notEqual(Math.floor(cells[b] / n), Math.floor(cells[b - 1] / n), where + ' row ' + b);
        }
        // same seed = same plan; order of the collections does not depend on the column count (resize keeps card b)
        assert.deepEqual(S.moodPlan(count, cols, n, S.seededRandom(seed)), plan, where);
        assert.deepEqual(S.moodPlan(count, cols, 2, S.seededRandom(seed)).map((m) => m.collection), plan.map((m) => m.collection), where);
        if (count === 51 && n === 5) {
          layouts.add(plan.map((m) => m.before).join());
          orders.add(plan.slice(0, 5).map((m) => m.collection.id).join(''));
        }
      }
    }
  }
  // a reload really changes the feed: many different layouts and brand orders over 300 seeds
  assert.ok(layouts.size > 250, layouts.size + ' layouts');
  assert.ok(orders.size > 60, orders.size + ' brand orders');
  // the old fixed layout put every card in one column at 5 columns (cells 1, 6, 11 ...): now no seed does
  for (let seed = 1; seed <= 300; seed++) {
    const cells = moodCells(S.moodPlan(51, cols, 5, S.seededRandom(seed)));
    assert.ok(new Set(cells.map((c) => c % 5)).size >= 3, 'seed ' + seed + ' columns');
  }
  assert.deepEqual(S.moodPlan(51, [], 5, Math.random), []);
  assert.deepEqual(S.moodPlan(1, cols, 5, Math.random), []);
});

test('mood photos (NOTO-1): k-th card of a collection = its k-th photo, in turn', () => {
  // photos in turn; none = null (the card shows a frame)
  const c = { moodPhotos: ['x', 'y', 'z'] };
  assert.deepEqual([0, 1, 2, 3, 4].map((k) => S.moodPhoto(c, k)), ['x', 'y', 'z', 'x', 'y']);
  assert.equal(S.moodPhoto({ id: 'nce' }, 0), null);
  assert.equal(S.moodPhoto(c, -1), 'x');
});

test('moodMax (NCE-1, FILIP 20:14 "only twice"): a capped collection gets at most that many cards, the others take its turns', () => {
  const cols = [{ id: 'a' }, { id: 'b' }, { id: 'c', moodMax: 2 }, { id: 'd' }, { id: 'e' }];
  for (const count of [2, 20, 51, 71, 120]) {
    for (const n of [2, 3, 5]) {
      for (let seed = 1; seed <= 200; seed++) {
        const plan = S.moodPlan(count, cols, n, S.seededRandom(seed));
        const where = 'count ' + count + ' n ' + n + ' seed ' + seed;
        // still one card per block of 4 products
        assert.equal(plan.length, Math.floor((count - 2) / 4) + 1, where);
        const capped = plan.filter((m) => m.collection.id === 'c');
        assert.ok(capped.length <= 2, where + ': ' + capped.length + ' capped cards');
        // a long feed shows the capped collection exactly twice, in its first two turns
        if (plan.length >= 10) assert.equal(capped.length, 2, where);
        // k = the k-th card of its collection (so the k-th photo), counted per collection
        const seen = {};
        for (const m of plan) {
          assert.equal(m.k, seen[m.collection.id] || 0, where);
          seen[m.collection.id] = m.k + 1;
        }
        // the first 5 cards are still the 5 collections in a random order; the rest go round without the full one
        assert.equal(new Set(plan.slice(0, 5).map((m) => m.collection.id)).size, Math.min(plan.length, 5), where);
        const others = Object.keys(seen).filter((id) => id !== 'c').map((id) => seen[id]);
        assert.ok(Math.max(...others) - Math.min(...others) <= 1, where + ' others in turn ' + others);
        // the resize rule holds: the collections of the cards do not depend on the column count
        assert.deepEqual(S.moodPlan(count, cols, 2, S.seededRandom(seed)).map((m) => m.collection), plan.map((m) => m.collection), where);
      }
    }
  }
  // every collection full: no more cards after them
  const full = [{ id: 'x', moodMax: 1 }, { id: 'y', moodMax: 2 }];
  assert.equal(S.moodPlan(71, full, 3, S.seededRandom(5)).length, 3);
  assert.deepEqual(S.moodPlan(71, [{ id: 'z', moodMax: 0 }], 3, S.seededRandom(5)), []);
});

// FILIP's campaign photos per brand: Moloka Noto (NOTO-1, 15:31), Success and Bergman (NOTO-2, 16:10), Trunique (NOTO-3, 16:27),
// NCE "Unsere Klassiker" (NCE-1, 20:14: one photo, only 2 cards in the feed)
const MOOD_PHOTOS = {
  moloka: { photos: 3, src: /^img\/mood\/moloka-noto-\d+\.jpg$/ },
  success: { photos: 3, src: /^img\/mood\/success-[123]\.jpg$/ },
  bergman: { photos: 3, src: /^img\/mood\/bergman-[123]-[a-z]+\.jpg$/ },
  trunique: { photos: 3, src: /^img\/mood\/trunique-[123]\.jpg$/ },
  nce: { photos: 1, src: /^img\/mood\/nce-unsere-klassiker\.jpg$/, max: 2 }
};

test('mood cards in "Alle" with campaign photos (NOTO-1..3, NCE-1): every brand, each card of a brand the next photo', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  // every collection has campaign photos now (NCE-1): no frame card left in the feed
  assert.deepEqual(D.COLLECTIONS.map((c) => c.id).sort(), Object.keys(MOOD_PHOTOS).sort());
  for (const id of Object.keys(MOOD_PHOTOS)) {
    const want = MOOD_PHOTOS[id];
    const c = D.COLLECTIONS.find((x) => x.id === id);
    assert.equal(c.moodPhotos.length, want.photos, id);
    assert.equal(new Set(c.moodPhotos).size, want.photos, id + ' photos differ');
    assert.equal(c.moodMax, want.max, id + ' moodMax');
    for (const src of c.moodPhotos) {
      assert.match(src, want.src);
      const b = fs.readFileSync(path.join(__dirname, '..', 'app', src));
      assert.equal(b.toString('hex', 0, 3), 'ffd8ff', src + ' is a JPEG');
      // downscaled for the app (FILIP's originals are up to ~20 MB): a card is at most ~400 px wide on a 2x screen
      assert.ok(b.length < 150 * 1024, src + ' ' + b.length + ' bytes');
    }
    // the real feed (71 products = 18 mood cards, 5 brands in a random order, LOSOWO-1): the brand's cards show its
    // photos in order, each one another photo while it has more; NCE exactly 2 cards, the 4 others 4 each
    for (let seed = 1; seed <= 50; seed++) {
      const shown = S.moodPlan(D.PRODUCTS.length, D.COLLECTIONS, 5, S.seededRandom(seed))
        .filter((m) => m.collection.id === id).map((m) => S.moodPhoto(m.collection, m.k));
      if (want.max) assert.equal(shown.length, want.max, id + ' seed ' + seed);
      else assert.ok(shown.length >= 2, 'feed has ' + shown.length + ' ' + id + ' cards');
      const n = Math.min(shown.length, want.photos);
      assert.deepEqual(shown.slice(0, n), c.moodPhotos.slice(0, n), id + ' seed ' + seed);
    }
  }
});

test('NCE tagline (NCE-1, FILIP 20:14): "Unsere Klassiker" instead of "Titan und Leichtigkeit"', () => {
  const nce = D.COLLECTIONS.find((c) => c.id === 'nce');
  assert.equal(nce.tagline, 'Unsere Klassiker');
  assert.ok(D.COLLECTIONS.every((c) => !/Leichtigkeit/.test(c.tagline)));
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
  assert.deepEqual(calls, ['masonry(list, showStrip, true)', 'masonry(list, false)', 'masonry(list, false)']);
  assert.equal((app.match(/colorCountLabel/g) || []).length, 1, 'used once, in the feed tile');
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

test('thumbnails (MINI-1, D19a): every product photo has a smaller JPEG copy, long side 600 px, and no thumbnail is left over', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const APP = path.join(__dirname, '..', 'app');
  const photos = D.PRODUCTS.flatMap((p) => p.colors.flatMap((c) => c.photos || []));
  assert.ok(photos.length > 500, 'the real models have photos');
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
