// JASNO-1 (FILIP 13:39): tile and page backgrounds stay light - every tone halfway to white from the old palette,
// same hue - and the rule holds for every tone added later ("na przyszlosc we wszystkich").
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', 'app');
const css = fs.readFileSync(path.join(root, 'css', 'app.css'), 'utf8');
const appJs = fs.readFileSync(path.join(root, 'js', 'app.js'), 'utf8');

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const halfToWhite = (hex) => '#' + rgb(hex).map((c) => Math.round(255 - (255 - c) / 2).toString(16).padStart(2, '0')).join('');
// share = how much closer to white (0.3 = 30% of the distance to white)
const towardWhite = (hex, share) => '#' + rgb(hex).map((c) => Math.round(255 - (255 - c) * (1 - share)).toString(16).padStart(2, '0')).join('');
// KONTRAST-1 (FILIP 2026-12-04 17:37): from the JASNO-1 tones, the darker ones (a channel below #f0) 30% closer to white,
// the lighter ones 20% - "zeby nie byly biale": every tone keeps a channel at most #f9
const JASNO1 = ['#efece7', '#e8e4dd', '#f4f2ee', '#e2ddd4', '#eceae6'].map(halfToWhite);
const kontrast1 = (hex) => towardWhite(hex, Math.min(...rgb(hex)) < 0xf0 ? 0.3 : 0.2);
const NOT_WHITE = 0xf9;

function tones() {
  const m = appJs.match(/var TONES = \[([^\]]*)\];/);
  assert.ok(m, 'TONES in app.js');
  return m[1].split(',').map((s) => s.trim().replace(/'/g, ''));
}
const paper2 = () => css.match(/--paper-2: (#[0-9a-f]{6});/)[1];
const bodyBg = () => css.match(/\nbody \{[^}]*background: (#[0-9a-f]{6});/)[1];

// darkest channel allowed in a background tone: the darkest tone after JASNO-1 (#f1eeea -> 0xea)
const FLOOR = 0xea;

test('tile tones and paper-2 = the JASNO-1 tones lightened by KONTRAST-1, body = JASNO-1', () => {
  assert.deepEqual(tones(), JASNO1.map(kontrast1));
  assert.deepEqual(tones(), ['#f9f8f5', '#f7f6f3', '#fbfaf9', '#f5f3f0', '#f8f7f5']);
  assert.equal(paper2(), kontrast1(halfToWhite('#f6f4f0')));
  assert.equal(bodyBg(), halfToWhite('#ebe8e3'));
});

test('photo backgrounds are not white (FILIP 17:37)', () => {
  for (const hex of [...tones(), paper2()]) {
    assert.ok(Math.min(...rgb(hex)) <= NOT_WHITE, hex + ' too close to white');
  }
});

test('every product photo multiplied into its tone gets the contrast filter (KONTRAST-1)', () => {
  assert.match(css, /--photo-filter: contrast\(1\.\d+\) saturate\(1\.\d+\);/);
  for (const sel of ['.photo', '.gallery__shot img', '.swatch__pic img']) {
    const esc = sel.replace(/[.*]/g, '\\$&');
    const rule = css.match(new RegExp('\\n' + esc + ' \\{([^}]*)\\}'));
    assert.ok(rule, sel + ' rule');
    assert.match(rule[1], /mix-blend-mode: multiply;/, sel);
    assert.match(rule[1], /filter: var\(--photo-filter\);/, sel);
  }
});

test('every background tone stays light: no channel below the JASNO-1 floor', () => {
  for (const hex of [...tones(), paper2(), bodyBg()]) {
    assert.ok(Math.min(...rgb(hex)) >= FLOOR, hex + ' darker than #' + FLOOR.toString(16).repeat(3));
  }
});

test('collection tones (hero, mood tiles) stay light too', () => {
  const { COLLECTIONS } = require('../app/js/data.js');
  assert.ok(COLLECTIONS.length >= 5, 'collections loaded');
  for (const c of COLLECTIONS) {
    assert.ok(Math.min(...rgb(c.tone)) >= FLOOR, c.id + ' tone ' + c.tone);
  }
});
