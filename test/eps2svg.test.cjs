// tools/eps2svg.cjs (D16b): an Illustrator EPS logo -> SVG, one <path> per fill. Run: node --test test/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { convert, postScript } = require('../tools/eps2svg.cjs');

// a tiny AI-style EPS: page 200 x 100, clip rectangle, two overlapping squares - the second drawn the other way round,
// so in ONE nonzero path their overlap would be a hole; as two fills (PostScript) it is filled
function eps(body, { color = '0 0 0 1 cmyk' } = {}) {
  return Buffer.from([
    '%!PS-Adobe-3.0 EPSF-3.0', '%%BoundingBox: 0 0 200 100', '%%Page: 1 1', '%%EndPageSetup',
    '1 -1 scale 0 -100 translate', 'pgsv', '[1 0 0 1 0 0 ]ct', 'gsave', 'np',
    '0 0 mo', '200 0 li', '200 100 li', '0 100 li', 'cp', 'clp',
    color, ...body, 'grestore', '%%PageTrailer', '%%EOF', '',
  ].join('\r\n'), 'latin1');
}
const SQUARE_A = ['10 10 mo', '60 10 li', '60 60 li', '10 60 li', 'cp', 'f'];
const SQUARE_B = ['30 30 mo', '30 80 li', '80 80 li', '80 30 li', 'cp', 'f']; // opposite direction

test('two fills -> two <path> in one <g fill>, viewBox from the clip, coordinates copied as they are', () => {
  const res = convert(eps([...SQUARE_A, ...SQUARE_B]), { fill: '#111', label: 'Bergman & Co' });
  assert.deepEqual(res.paths, ['M10 10L60 10L60 60L10 60Z', 'M30 30L30 80L80 80L80 30Z']);
  assert.equal(res.svg, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" role="img" aria-label="Bergman &amp; Co">' +
    '<g fill="#111"><path d="M10 10L60 10L60 60L10 60Z"/><path d="M30 30L30 80L80 80L80 30Z"/></g></svg>\n');
  assert.equal((res.svg.match(/<path /g) || []).length, 2, 'never one merged path (D16b: holes where shapes overlap)');
  assert.deepEqual(res.count, { M: 2, L: 6, C: 0, Z: 2 }, 'the clip is not counted');
  const curve = convert(eps(['0 0 mo', '1.123456 2 3 4 5 6 cv', 'cp', 'f']));
  assert.deepEqual(curve.paths, ['M0 0C1.1235 2 3 4 5 6Z'], 'curveto, 4 decimals');
  assert.match(curve.svg, /<g fill="#000">/, 'default fill');
});

test('a DOS EPS (binary header) is read from its PostScript part', () => {
  const ps = eps(SQUARE_A);
  const head = Buffer.alloc(30);
  head.writeUInt32BE(0xc5d0d3c6, 0);
  head.writeUInt32LE(30, 4);
  head.writeUInt32LE(ps.length, 8);
  const dos = Buffer.concat([head, ps, Buffer.from('TIFF preview bytes')]);
  assert.equal(postScript(dos), ps.toString('latin1'));
  assert.deepEqual(convert(dos).paths, convert(ps).paths);
});

test('anything that would draw differently from the artwork is refused', () => {
  assert.throws(() => convert(eps(['10 10 mo', '60 10 li', 'S'])), /unsupported operator: S/);
  assert.throws(() => convert(eps(SQUARE_A, { color: '0 0 1 0 cmyk' })), /expected one black fill/);
  assert.throws(() => convert(eps([...SQUARE_A, '0 0 0 1 cmyk'])), /second colour/);
  assert.throws(() => convert(eps(['10 10 mo', '60 10 li'])), /path without fill at the end/);
  assert.throws(() => convert(eps(['f'])), /fill without a path/);
  assert.throws(() => convert(eps([])), /no filled path/);
  assert.throws(() => convert(Buffer.from('%!PS\n')), /no %%EndPageSetup/);
  assert.throws(() => convert(Buffer.from(eps(SQUARE_A).toString('latin1').replace('0 -100 translate', '0 -90 translate'), 'latin1')), /clip is not 0 0 W H/);
});
