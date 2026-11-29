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

function tones() {
  const m = appJs.match(/var TONES = \[([^\]]*)\];/);
  assert.ok(m, 'TONES in app.js');
  return m[1].split(',').map((s) => s.trim().replace(/'/g, ''));
}
const paper2 = () => css.match(/--paper-2: (#[0-9a-f]{6});/)[1];
const bodyBg = () => css.match(/\nbody \{[^}]*background: (#[0-9a-f]{6});/)[1];

// darkest channel allowed in a background tone: the darkest tone after JASNO-1 (#f1eeea -> 0xea)
const FLOOR = 0xea;

test('tile tones, paper-2 and body = the pre-JASNO-1 palette halfway to white', () => {
  assert.deepEqual(tones(), ['#efece7', '#e8e4dd', '#f4f2ee', '#e2ddd4', '#eceae6'].map(halfToWhite));
  assert.equal(paper2(), halfToWhite('#f6f4f0'));
  assert.equal(bodyBg(), halfToWhite('#ebe8e3'));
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
