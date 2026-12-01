// RWD-1: the phone layout stays the base; wider screens only add rules inside min-width media queries.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const css = fs.readFileSync(path.join(__dirname, '..', 'app', 'css', 'app.css'), 'utf8');

// returns the body of the first "@media (<query>) { ... }" block (brace matched)
function mediaBlock(query) {
  const start = css.indexOf('@media (' + query + ') {');
  assert.ok(start >= 0, '@media (' + query + ') exists');
  let depth = 0;
  for (let i = css.indexOf('{', start); i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}' && --depth === 0) return css.slice(css.indexOf('{', start) + 1, i);
  }
  throw new Error('unclosed @media (' + query + ')');
}

test('phone first: base .app is a 480 px column, every @media is a min-width query', () => {
  const base = css.slice(0, css.indexOf('@media'));
  assert.match(base, /\.app \{\s*max-width: 480px;/);
  const queries = css.match(/@media [^{]*\{/g).map((q) => q.slice(0, -1).trim());
  assert.deepEqual(queries, ['@media (min-width: 720px)', '@media (min-width: 720px) and (max-width: 1023px) and (max-height: 500px)',
    '@media (min-width: 1024px)', '@media (min-width: 1240px)']);
});

test('logo on a computer (D7): taller bar and logo from 1024 px, the phone and tablet keep 68 / 48 px', () => {
  const base = css.slice(0, css.indexOf('@media'));
  assert.match(base, /--topbar-h: 68px;/);
  assert.match(base, /\.topbar__logo \{ height: 48px; width: auto; display: block; \}/);
  const desk = mediaBlock('min-width: 1024px');
  assert.match(desk, /:root \{ --topbar-h: 84px; \}/);
  assert.match(desk, /\.topbar__logo \{ height: 64px; \}/);
  assert.doesNotMatch(mediaBlock('min-width: 720px'), /topbar__logo|--topbar-h:/);
  // every height that follows the bar uses the variable (no 68 px written anywhere else)
  assert.equal((css.match(/\b68px/g) || []).length, 1);
});

test('Neu strip (D13c): one line per name, "…" for what does not fit, the full name in the title', () => {
  const base = css.slice(0, css.indexOf('@media'));
  assert.match(base, /\.strip__item \.tile__name \{ font-size: 12px; letter-spacing: -\.01em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; \}/);
  const js = fs.readFileSync(path.join(__dirname, '..', 'app', 'js', 'app.js'), 'utf8');
  assert.match(js, /'<a class="strip__item" href="#\/p\/' \+ p\.id \+ '" title="' \+ esc\(p\.name\) \+ '">/);
});

test('phone on its side (D13b): only between the tablet and the computer layout and only on a short screen - the photo fits between the bars, the buy bar sticks', () => {
  const side = mediaBlock('min-width: 720px) and (max-width: 1023px) and (max-height: 500px');
  assert.match(side, /\.pdp__img \{ width: min\(100%, calc\(100svh - var\(--topbar-h\) - var\(--tabbar-h\) - 24px\)\); justify-self: center; \}/);
  assert.match(side, /\.buybar \{ grid-row: 1 \/ span 2; position: sticky; bottom: calc\(var\(--tabbar-h\) \+ env\(safe-area-inset-bottom\)\);/);
  assert.match(side, /\.pdp__body \{ grid-row: 1 \/ span 2; padding-bottom: 84px; \}/);
  // it comes after the tablet block (same selectors, the later rule wins)
  assert.ok(css.indexOf('@media (min-width: 720px) and') > css.indexOf('@media (min-width: 720px) {'));
});

test('tablet (720 px+): full width up to 1280 px, 3 columns, product page in two columns', () => {
  const tablet = mediaBlock('min-width: 720px');
  assert.match(tablet, /\.app \{ max-width: 1280px; \}/);
  assert.match(tablet, /:root \{ --cols: 3; \}/);
  assert.match(tablet, /#view:has\(> \.pdp\) \{[^}]*grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1fr\);/);
  assert.match(tablet, /#view:has\(> \.lines\), #view:has\(> \.account\), #view:has\(> \.empty-state\) \{ max-width: 760px;/);
  assert.doesNotMatch(tablet, /border-radius: 28px/, 'the old phone-card look on wide screens is gone');
});

test('computer (1024 px+): tab bar in the top bar, 4 then 5 columns', () => {
  const desk = mediaBlock('min-width: 1024px');
  assert.match(desk, /\.tabbar \{[^}]*top: 0;[^}]*height: var\(--topbar-h\);/);
  assert.match(desk, /:root \{ --cols: 4; \}/);
  assert.match(mediaBlock('min-width: 1240px'), /:root \{ --cols: 5; \}/);
});

test('masonry (MOLOKA-6): explicit flex columns, 2 on a phone, no CSS multi-column left (it filled column by column)', () => {
  const base = css.slice(0, css.indexOf('@media'));
  assert.match(base, /:root \{ --cols: 2; \}/);
  assert.match(base, /\.masonry \{ display: flex; align-items: flex-start; gap: 10px; padding: 0 12px; \}/);
  assert.match(base, /\.masonry__col \{ flex: 1 1 0; min-width: 0; \}/);
  assert.doesNotMatch(css, /[\s;{]columns: \d/);
});

test('feed columns (D21a / D27a): only 2-5 - the brand-card rule (LOSOWO-1, placeCards) is proven for 2-5 columns only', () => {
  // store.test.cjs "brand cards on a page" checks every page for n = 2, 3, 4, 5; from 6 columns the rule (other column
  // and other row than the card before) is sometimes impossible inside a block and the fallback may break it. A new
  // breakpoint with 6+ columns has to change the rule and that test first, then this list.
  const cols = [...css.matchAll(/--cols: (\d+);/g)].map((m) => Number(m[1]));
  assert.deepEqual(cols, [2, 3, 4, 5]);
});

test('brand logo hero: every logo in the same 14:5 box (contain), light hero and light mood card with the same edge (BERGMAN-3)', () => {
  const base = css.slice(0, css.indexOf('@media'));
  assert.match(base, /\.hero--logo \.hero__logo \{[^}]*aspect-ratio: 14 \/ 5;[^}]*object-fit: contain;/);
  const edge = 'color: var(--ink); box-shadow: inset 0 0 0 1px var(--line); }';
  assert.ok(base.includes('.hero--light { ' + edge), 'light hero keeps the hairline edge');
  assert.ok(base.includes('.mood--light { ' + edge), 'light mood card in "Alle" keeps the hairline edge');
  // no media query sets a logo height or aspect ratio of its own: the box only scales with the width
  assert.doesNotMatch(css, /\.hero__logo \{[^}]*(height: \d|aspect-ratio: (?!14 \/ 5))/);
});

test('search (SZUKAJ-1): on a computer the brand chips and the search share one row, search on the right; phone unchanged', () => {
  const js = fs.readFileSync(path.join(__dirname, '..', 'app', 'js', 'app.js'), 'utf8');
  // the search bar and the brand chips sit together in one .finder box (search first in the markup)
  assert.match(js, /'<div class="finder"><div class="searchbar">[^\n]*\n[^\n]*\n\s*'<nav class="chips">' \+ chips \+ '<\/nav><\/div>' \+/);
  // phone: no .finder rule at all, so search and chips stay stacked as before
  const base = css.slice(0, css.indexOf('@media'));
  assert.doesNotMatch(base, /\.finder/);
  assert.doesNotMatch(mediaBlock('min-width: 720px'), /\.finder/);
  const desk = mediaBlock('min-width: 1024px');
  assert.match(desk, /\.finder \{ display: flex; align-items: center;[^}]*\}/);
  assert.match(desk, /\.finder \.chips \{ order: 1; flex: 1 1 auto;[^}]*\}/);
  assert.match(desk, /\.finder \.searchbar \{ order: 2; flex: 0 1 380px; margin: 0; \}/);
  // the old full-width search row above the chips is gone
  assert.doesNotMatch(desk, /\.searchbar \{ max-width: 560px/);
});

test('colour tiles (KOLORY-1): real colours as 4 square photo tiles per row, bar under the chosen one; demo dots unchanged', () => {
  const js = fs.readFileSync(path.join(__dirname, '..', 'app', 'js', 'app.js'), 'utf8');
  assert.match(js, /'<div class="swatches' \+ \(product\.colors\[0\]\.photos \? ' swatches--photo' : ''\) \+ '">'/);
  // the photo (its thumbnail, MINI-1) sits in its own square box and is scaled for that box (FOTO-2), no 2:1 box left
  assert.match(js, /'<span class="swatch__pic"><img src="' \+ esc\(thumbSrc\(c\.photos\[0\]\)\) \+ '" alt=""' \+ scaleAttr\(product, 1, false\)/);
  assert.doesNotMatch(js, /scaleAttr\(product, 2,/);
  const base = css.slice(0, css.indexOf('@media'));
  assert.match(base, /\.swatches--photo \{ display: grid; grid-template-columns: repeat\(4, minmax\(0, 1fr\)\);[^}]*\}/);
  assert.match(base, /\.swatch__pic \{[^}]*aspect-ratio: 1 \/ 1;[^}]*overflow: hidden;[^}]*\}/);
  assert.match(base, /\.swatch__pic img \{[^}]*object-fit: contain;[^}]*mix-blend-mode: multiply;[^}]*\}/);
  // ROGI-1 (FILIP I2, 11:38): the tile is rounded like the other small photo boxes, the bar moved under the box onto the colour code
  assert.match(base, /\.swatch__pic \{[^}]*border-radius: 12px;[^}]*\}/);
  assert.match(base, /\.strip__img \{[^}]*border-radius: 12px;[^}]*\}/);
  assert.match(base, /\.line__img \{[^}]*border-radius: 12px;[^}]*\}/);
  assert.doesNotMatch(base, /\.swatch__pic \{[^}]*border-bottom/);
  assert.match(base, /\.swatch__pic \+ span \{ border-top: 3px solid transparent; padding-top: 4px; \}/);
  assert.match(base, /\.swatch--photo\.on \.swatch__pic \+ span \{ border-top-color: var\(--ink\); \}/);
  assert.doesNotMatch(css, /aspect-ratio: 2 \/ 1/);
  // no media query resizes the tiles: 4 per row on every screen
  assert.doesNotMatch(css.slice(css.indexOf('@media')), /swatch/);
  // demo colours keep their 34 px dot
  assert.match(base, /\.swatch \{\s*width: 34px;\s*height: 34px;\s*border-radius: 50%;/);
});

test('sizes (TABELKA-1): one row under a thin line, no boxed table, same on every screen', () => {
  const base = css.slice(0, css.indexOf('@media'));
  const specs = base.match(/\.specs \{([^}]*)\}/);
  assert.ok(specs, 'base .specs rule');
  assert.match(specs[1], /display: flex;/);
  assert.match(specs[1], /flex-wrap: wrap;/);
  // FILIP 18:45 "even thinner": a 0.5 px strip on top (a 0.5 px border would be rounded up to 1 px by Chrome)
  assert.match(specs[1], /background: linear-gradient\(var\(--ink\), var\(--ink\)\) top left \/ 100% 0\.5px no-repeat;/);
  assert.doesNotMatch(specs[1], /border|grid/, 'no boxed table left, no border line');
  assert.doesNotMatch(css, /\.specs div|specs--one/);
  assert.doesNotMatch(css.slice(css.indexOf('@media')), /specs/);
  const js = fs.readFileSync(path.join(__dirname, '..', 'app', 'js', 'app.js'), 'utf8');
  assert.match(js, /'<dl class="specs">' \+/);
  assert.doesNotMatch(js, /specs--one/);
  // label above value in each column, in this order (FILIP's mockup)
  const order = ['Glasbreite', 'Steg', 'Bügel', 'Material'].map((t) => js.indexOf('<dt>' + t + '</dt>'));
  assert.ok(order.every((i, k) => i > 0 && (k === 0 || i > order[k - 1])), 'Glasbreite, Steg, Bügel, Material');
  // FILIP 18:45: on a wide screen the buy button sits low, its bottom level with the photo's (grid row 2 ends with the photo)
  const wide = mediaBlock('min-width: 720px');
  assert.match(wide, /\.buybar \{ grid-column: 2; grid-row: 2; align-self: end;/);
  assert.match(wide, /\.pdp__img \{ grid-column: 1; grid-row: 1 \/ span 2;/);
});

test('colour count (FARBEN-1): smaller than the name, light weight (FILIP 19:19 "thinner"), never split over two lines', () => {
  const base = css.slice(0, css.indexOf('@media'));
  assert.match(base, /\.tile__colors \{ font-size: 12px; font-weight: 300; white-space: nowrap; \}/);
  assert.doesNotMatch(css.slice(css.indexOf('@media')), /\.tile__colors/, 'same on every screen');
});

test('Sale % tab (SALE-1, FILIP 20:50): between Nachbestellen and Warenkorb, the only red tab, its own page', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8');
  const js = fs.readFileSync(path.join(__dirname, '..', 'app', 'js', 'app.js'), 'utf8');
  const nav = html.slice(html.indexOf('<nav class="tabbar">'), html.indexOf('</nav>'));
  const tabs = [...nav.matchAll(/<a href="#\/(\w+)" data-tab="(\w+)"([^>]*)>/g)];
  assert.deepEqual(tabs.map((t) => t[2]), ['start', 'neu', 'fav', 'nach', 'sale', 'cart']);
  assert.deepEqual(tabs.map((t) => t[1]), tabs.map((t) => t[2]), 'each tab links to its own route');
  // only the Sale tab carries the red class, and its label is FILIP's name
  assert.deepEqual(tabs.filter((t) => /tabbar__sale/.test(t[3])).map((t) => t[2]), ['sale']);
  assert.match(nav, /data-tab="sale" class="tabbar__sale">[\s\S]*?<span>Sale %<\/span>/);
  // red = one variable, used only by the Sale tab and its page
  assert.match(css, /--sale: #d71920;/);
  const uses = css.match(/[^\n]*var\(--sale\)[^\n]*/g).map((l) => l.trim());
  assert.deepEqual(uses, [
    '.tabbar a.tabbar__sale { color: var(--sale); }',
    '.empty-state--sale > svg { color: var(--sale); }',
    '.tabbar a.tabbar__sale, .tabbar a.tabbar__sale:hover { color: var(--sale); }',
    '.tabbar a.tabbar__sale.active { box-shadow: inset 0 -2px 0 var(--sale); }'
  ]);
  // phone tab bar has one column per tab
  assert.match(css.slice(0, css.indexOf('@media')), /\.tabbar \{[^}]*grid-template-columns: repeat\(6, 1fr\);/);
  assert.match(js, /case 'sale': viewSale\(\); break;/);
  assert.match(js, /function viewSale\(\) \{\s*setTop\(null\);\s*setTab\('sale'\);/);
});

test('brand cards (D21c / D27c): one render of the feed and one relayout make the card plan once each', () => {
  const js = fs.readFileSync(path.join(__dirname, '..', 'app', 'js', 'app.js'), 'utf8');
  const body = (name) => {
    const start = js.indexOf('  function ' + name + '(');
    assert.ok(start > 0, name);
    return js.slice(start, js.indexOf('\n  }\n', start));
  };
  const calls = (name) => (body(name).match(/moodPlanFor\(/g) || []).length;
  assert.equal(calls('masonry'), 1);
  assert.equal(calls('relayoutMasonry'), 1);
  assert.equal(calls('mixMoods'), 0, 'mixMoods takes the plan, never makes it');
  assert.match(body('mixMoods'), /^  function mixMoods\(products, plan, moods\) \{/);
  // moodPlanFor itself is the only caller of S.moodPagePlan
  assert.equal((js.match(/S\.moodPagePlan\(/g) || []).length, 1);
});
