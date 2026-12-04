// Converts an Adobe Illustrator EPS (AGM operators) logo into SVG paths 1:1 (no redrawing).
// Reads the DOS EPS binary header, takes the PostScript part, and inside "%%EndPageSetup" ... "%%PageTrailer"
// keeps the path operators mo / li / cv / cp and the fill f. The first closed path before "clp" is the
// page clip (= viewBox) and is not drawn. The page setup "1 -1 scale 0 -H translate" maps (x, y) to
// (x, H - y) in PostScript, i.e. the coordinates are already top-down like SVG, so they are copied as is.
// D16b: every "f" becomes its own <path> (as PostScript fills each one on its own). One path for all fills (BERGMAN-1)
// was right only while no two shapes overlap: overlapping shapes drawn in opposite directions would cut holes (nonzero).
// Refuses (throws) on any other drawing operator (stroke, eofill, other colour, transform, image),
// so the output cannot silently differ from the artwork.
// Usage: node tools/eps2svg.cjs <logo.eps> <out.svg> [fill] [aria-label]   (moved from agents/chat/artefakty/BERGMAN-1)
'use strict';
const fs = require('node:fs');

// the PostScript text of an EPS file (a DOS EPS starts with C5 D0 D3 C6 and the offset / length of the PostScript part)
function postScript(buf) {
  if (buf.length >= 12 && buf.readUInt32BE(0) === 0xc5d0d3c6) {
    const off = buf.readUInt32LE(4);
    const len = buf.readUInt32LE(8);
    buf = buf.subarray(off, off + len);
  }
  return buf.toString('latin1');
}

const ALLOWED = new Set(['pgsv', 'gsave', 'grestore', 'np', 'sop', 'add_res', 'pgrs', 'ifelse', '/0', ']ct']);
const r = (v) => String(+Number(v).toFixed(4));
const xmlAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

// EPS bytes -> { svg, paths, color, width, height, count }
function convert(buf, { fill = '#000', label = 'Logo' } = {}) {
  const src = postScript(buf);
  const start = src.indexOf('%%EndPageSetup');
  const end = src.indexOf('%%PageTrailer');
  if (start < 0 || end < start) throw new Error('no %%EndPageSetup ... %%PageTrailer part');
  const lines = src.slice(start, end).split(/\r?\n/);

  const setup = lines.find((l) => /scale .* translate$/.test(l.trim()));
  const m = /^1\s+-1\s+scale\s+0\s+(-[\d.]+)\s+translate$/.exec(setup ? setup.trim() : '');
  if (!m) throw new Error('unexpected page setup: ' + setup);
  const H = -Number(m[1]);

  let clip = null;
  const paths = [];
  let pending = '';
  let color = null;
  const count = { M: 0, L: 0, C: 0, Z: 0 };
  for (const raw of lines.slice(1)) {
    const line = raw.trim();
    if (!line || line.startsWith('%')) continue;
    const t = line.split(/\s+/);
    const op = t[t.length - 1];
    const n = t.slice(0, -1);
    if (op === 'mo' && n.length === 2) { pending += 'M' + r(n[0]) + ' ' + r(n[1]); count.M++; }
    else if (op === 'li' && n.length === 2) { pending += 'L' + r(n[0]) + ' ' + r(n[1]); count.L++; }
    else if (op === 'cv' && n.length === 6) { pending += 'C' + n.map(r).join(' '); count.C++; }
    else if (op === 'cp' && n.length === 0) { pending += 'Z'; count.Z++; }
    else if (op === 'clp') {
      if (clip) throw new Error('second clip path');
      clip = pending; pending = ''; count.M--; count.L -= 3; count.Z--;
    }
    else if (op === 'f' && n.length === 0) {
      if (!pending) throw new Error('fill without a path');
      paths.push(pending); pending = '';
    }
    else if (op === 'cmyk') {
      if (color) throw new Error('second colour: ' + line);
      color = line;
    }
    else if (op === 'scale' || op === 'translate' || line === '[1 0 0 1 0 0 ]ct') { /* page setup, identity */ }
    else if (ALLOWED.has(op) || line.startsWith('false sop') || line.startsWith('[/DeviceCMYK]') ||
      line.includes('"AI11EPS"') || line.startsWith('userdict /annotatepage')) { /* state only, nothing drawn */ }
    else throw new Error('unsupported operator: ' + line);
  }
  if (pending) throw new Error('path without fill at the end');
  if (!paths.length) throw new Error('no filled path');
  if (color !== '0 0 0 1 cmyk') throw new Error('expected one black fill, got: ' + color);
  const cm = /^M(\S+) (\S+)L(\S+) (\S+)L(\S+) (\S+)L(\S+) (\S+)Z$/.exec(clip || '');
  if (!cm) throw new Error('clip is not a rectangle: ' + clip);
  const W = Math.max(+cm[3], +cm[5], +cm[7]);
  const CH = Math.max(+cm[2], +cm[4], +cm[6], +cm[8]);
  if (Math.abs(CH - H) > 1e-3 || +cm[1] !== 0 || +cm[2] !== 0) throw new Error('clip is not 0 0 W H: ' + clip);

  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + r(W) + ' ' + r(H) + '" role="img" aria-label="' + xmlAttr(label) + '">' +
    '<g fill="' + xmlAttr(fill) + '">' + paths.map((d) => '<path d="' + d + '"/>').join('') + '</g></svg>\n';
  return { svg, paths, color, width: r(W), height: r(H), count };
}

if (require.main === module) {
  const [, , epsPath, outPath, fill, label] = process.argv;
  if (!epsPath || !outPath) {
    console.error('usage: node tools/eps2svg.cjs <logo.eps> <out.svg> [fill] [aria-label]');
    process.exit(2);
  }
  try {
    const res = convert(fs.readFileSync(epsPath), { fill, label });
    fs.writeFileSync(outPath, res.svg);
    const c = res.count;
    console.log(outPath + ': fills ' + res.paths.length + ' (one <path> each), colour "' + res.color + '", viewBox 0 0 ' + res.width + ' ' +
      res.height + ', moveto ' + c.M + ', lineto ' + c.L + ', curveto ' + c.C + ', close ' + c.Z);
  } catch (err) {
    console.error('eps2svg: ' + err.message);
    process.exit(1);
  }
}

module.exports = { convert, postScript };
