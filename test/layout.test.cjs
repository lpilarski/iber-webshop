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
  const queries = css.match(/@media \([^)]*\)/g);
  assert.deepEqual(queries, ['@media (min-width: 720px)', '@media (min-width: 1024px)', '@media (min-width: 1240px)']);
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

test('brand logo hero: every logo in the same 14:5 box (contain), light hero and light mood card with the same edge (BERGMAN-3)', () => {
  const base = css.slice(0, css.indexOf('@media'));
  assert.match(base, /\.hero--logo \.hero__logo \{[^}]*aspect-ratio: 14 \/ 5;[^}]*object-fit: contain;/);
  const edge = 'color: var(--ink); box-shadow: inset 0 0 0 1px var(--line); }';
  assert.ok(base.includes('.hero--light { ' + edge), 'light hero keeps the hairline edge');
  assert.ok(base.includes('.mood--light { ' + edge), 'light mood card in "Alle" keeps the hairline edge');
  // no media query sets a logo height or aspect ratio of its own: the box only scales with the width
  assert.doesNotMatch(css, /\.hero__logo \{[^}]*(height: \d|aspect-ratio: (?!14 \/ 5))/);
});
