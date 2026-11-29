#!/usr/bin/env node
// Imports real Moloka models (FOTO-1 photos from molokaeyewear.pl) into the app (MOLOKA-5).
//   node tools/import-moloka.cjs <photo-folder> <catalog.json> [--check]
// <photo-folder> = FOTO-1 result (index.csv + MARKA\MODEL\"MODEL KOLOR widok.jpg"), <catalog.json> = FOTO-1 page data
// (type, material, measurements, offer per product page). The selection is tools/moloka-models.json.
// Writes app/js/moloka.js and copies the photos to app/img/products/<model>-<colour>-<view>.jpg byte for byte
// (PNG photos converted to JPEG by tools/png-to-jpg.ps1, MOLOKA-6).
// Never overwrites a different existing photo; --check writes nothing and fails when the app is not up to date.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const OUT_JS = path.join(ROOT, 'app', 'js', 'moloka.js');
const OUT_IMG = path.join(ROOT, 'app', 'img', 'products');

// photo order on the product page (the first one is the tile picture) and German alt text per view (FOTO-1 names)
const VIEWS = ['front', 'links', 'rechts', 'seite', 'perspektive', 'detail'];
const VIEW_ALT = {
  front: 'Vorderansicht',
  links: 'Ansicht links',
  rechts: 'Ansicht rechts',
  seite: 'Seitenansicht',
  perspektive: 'Ansicht von oben',
  detail: 'Detail'
};
// "plastik" frames are acetate; FILIP wants "Acetat" (trade term, same as the other collections in data.js), not "Kunststoff"
const MATERIAL = { metal: 'Metall', plastik: 'Acetat', tytan: 'Titan' };
const GENDER = { damskie: 'Damen', meskie: 'Herren' };

function fail(msg) {
  console.error('import-moloka: ' + msg);
  process.exit(1);
}

function readIndex(folder) {
  const text = fs.readFileSync(path.join(folder, 'index.csv'), 'utf8').replace(/^﻿/, '');
  const lines = text.split(/\r?\n/).filter(Boolean);
  const head = lines[0].split(';');
  return lines.slice(1).map((line) => {
    const cells = line.split(';');
    const row = {};
    head.forEach((k, i) => { row[k] = cells[i] || ''; });
    return row;
  });
}

// "51-20-140" or "• 54 mm - szerokość soczewki • 22 mm - ... • 145 mm - ..." -> { lens, bridge, temple }
function parseSize(text) {
  const m = /(\d{2})\D+(\d{2})\D+(\d{3})/.exec(text || '');
  return m ? { lens: Number(m[1]), bridge: Number(m[2]), temple: Number(m[3]) } : null;
}

function same(values, what, model) {
  const set = [...new Set(values.map((v) => JSON.stringify(v)))];
  if (set.length !== 1) fail(model + ': ' + what + ' differs between colours: ' + set.join(' | '));
  return JSON.parse(set[0]);
}

// "C12" -> 12 (colour codes sort as numbers)
function colourNo(code) {
  return Number(/^C(\d+)$/.exec(code)[1]);
}

// width / height of a JPEG from its SOF marker, of a PNG from IHDR (no image library on this station)
function imageSize(file) {
  const b = fs.readFileSync(file);
  if (b.toString('hex', 0, 8) === '89504e470d0a1a0a') return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  let i = 2;
  while (i + 9 < b.length && b[i] === 0xff) {
    const marker = b[i + 1];
    const len = b.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) };
    }
    i += 2 + len;
  }
  fail('no JPEG / PNG size in ' + file);
}

function viewKey(view) {
  const [base, extra] = view.split(' ');
  if (!VIEWS.includes(base) || (extra && extra !== 'clip') || view.split(' ').length > 2) return null;
  return VIEWS.indexOf(base) * 2 + (extra ? 1 : 0);
}

function build(folder, catalogFile) {
  const config = JSON.parse(fs.readFileSync(path.join(__dirname, 'moloka-models.json'), 'utf8'));
  const index = readIndex(folder);
  const pages = new Map(JSON.parse(fs.readFileSync(catalogFile, 'utf8')).filter((p) => p && p.url).map((p) => [p.url, p]));
  const lineBySource = new Map(config.lines.map((l) => [l.source, l]));
  // the app shows the models in the manufacturer's order (index.csv = site order, newest first; FILIP 2026-11-29 13:56)
  const siteOrder = [...new Set(index.map((r) => r.model))];
  const wanted = config.models.map((m) => m.model);
  if (new Set(wanted).size !== wanted.length) fail('a model is listed twice in moloka-models.json');
  const sorted = wanted.slice().sort((a, b) => siteOrder.indexOf(a) - siteOrder.indexOf(b));
  if (wanted.join() !== sorted.join()) fail('moloka-models.json is not in site order (index.csv), expected: ' + sorted.join(', '));
  const copies = [];
  const products = config.models.map((entry) => {
    const rows = index.filter((r) => r.model === entry.model);
    if (!rows.length) fail(entry.model + ': not in index.csv');
    const brand = same(rows.map((r) => r.marka), 'brand', entry.model);
    const source = entry.line || same(rows.map((r) => r.linia), 'line', entry.model) || (brand !== 'MOLOKA' ? brand : '');
    const line = source ? lineBySource.get(source) : null;
    if (source && !line) fail(entry.model + ': line "' + source + '" is not in moloka-models.json lines');
    const name = (line ? source : brand) + ' ' + entry.model;

    const codes = [...new Set(rows.map((r) => r.kolor))];
    for (const c of codes) if (!/^C\d+$/.test(c)) fail(entry.model + ': unexpected colour code ' + c);
    codes.sort((a, b) => colourNo(a) - colourNo(b));
    if (entry.cover) {
      if (!codes.includes(entry.cover)) fail(entry.model + ': cover ' + entry.cover + ' has no photos');
      codes.splice(codes.indexOf(entry.cover), 1);
      codes.unshift(entry.cover);
    }

    const pageOf = (code) => {
      const urls = [...new Set(rows.filter((r) => r.kolor === code).map((r) => r.strona))];
      if (urls.length !== 1 || !pages.has(urls[0])) fail(entry.model + ' ' + code + ': page data missing');
      return pages.get(urls[0]);
    };
    const colourPages = codes.map(pageOf);

    // a colour page without measurements (MM2613 C1) is no conflict: the frame is the same in every colour; different
    // measurements on two pages still fail
    // A model whose colour pages disagree (K2617: C1 52-19-140, C2 and C3 52-19-145) needs "size" in moloka-models.json:
    // it must be one of the sizes on the site, or null (no measurements shown, when no page can be trusted, e.g. a 1:1 split
    // until FILIP checks - MM2612 was null until his answer 53-19-140),
    // and is refused when the pages agree, so it never replaces site data.
    const sizes = colourPages.map((p) => parseSize(p.text)).filter(Boolean);
    let size;
    if (entry.size !== undefined) {
      const found = [...new Set(sizes.map((s) => JSON.stringify(s)))];
      if (found.length < 2) fail(entry.model + ': "size" is set but the colour pages agree - remove it');
      if (entry.size !== null && !/^\d{2}-\d{2}-\d{3}$/.test(entry.size)) fail(entry.model + ': size must look like 52-19-145 or be null');
      const chosen = entry.size === null ? null : parseSize(entry.size);
      if (chosen && !found.includes(JSON.stringify(chosen))) fail(entry.model + ': size ' + entry.size + ' is on none of its colour pages');
      size = chosen;
    } else {
      size = sizes.length ? same(sizes, 'size', entry.model) : null;
    }
    const materials = new Set();
    const genders = new Set();
    let sun = false;
    let isNew = false;
    for (const p of colourPages) {
      for (const word of (p.material || '').split(' ').filter(Boolean)) {
        if (!MATERIAL[word]) fail(entry.model + ': unknown material "' + word + '"');
        materials.add(word);
      }
      for (const word of (p.type || '').split(' ').filter(Boolean)) {
        if (word === 'przeciwsloneczne') sun = true;
        else if (GENDER[word]) genders.add(word);
        else fail(entry.model + ': unknown type "' + word + '"');
      }
      if (/\bnew\b/.test(p.offer || '')) isNew = true;
    }
    if (!materials.size) fail(entry.model + ': no material on the site');

    // photo sizes; a PNG (converted anyway) in another aspect than most photos of its model gets a white canvas in the
    // model's aspect (MR06 C2 front 1536x1024 among 1920x1440), so one photoFit fits every photo of the model
    const ratio = (s) => Math.round((100 * s.w) / s.h) / 100; // 1920x1921 counts as square
    const sizeOf = new Map(rows.map((r) => [r, imageSize(path.join(folder, r.plik))]));
    const counts = new Map();
    for (const s of sizeOf.values()) counts.set(ratio(s), (counts.get(ratio(s)) || 0) + 1);
    const common = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const model = [...sizeOf.values()].find((s) => ratio(s) === common);
    const canvasOf = (r) => {
      const s = sizeOf.get(r);
      if (!/\.png$/i.test(r.plik) || ratio(s) === common) return null;
      return ratio(s) > common
        ? { w: s.w, h: Math.round((s.w * model.h) / model.w) }
        : { w: Math.round((s.h * model.w) / model.h), h: s.h };
    };

    const colors = codes.map((code) => {
      const shots = rows.filter((r) => r.kolor === code).map((r) => {
        const key = viewKey(r.widok);
        if (key === null) fail(entry.model + ' ' + code + ': unknown view "' + r.widok + '"');
        return { row: r, key };
      }).sort((a, b) => a.key - b.key);
      const photos = shots.map(({ row }) => {
        const file = (entry.model + '-' + code + '-' + row.widok.replace(' ', '-')).toLowerCase() + '.jpg';
        copies.push({ from: path.join(folder, row.plik), to: path.join(OUT_IMG, file), sha: row.sha256, convert: /\.png$/i.test(row.plik),
          canvas: canvasOf(row) });
        const [base, extra] = row.widok.split(' ');
        return { src: 'img/products/' + file, alt: name + ' ' + code + ' – ' + VIEW_ALT[base] + (extra ? ' mit Sonnenclip' : '') };
      });
      return { key: code.toLowerCase(), name: code, hex: null, stock: 'in', photos };
    });

    // Most photos are 1920x1920 with the frame across ~89 % of the width; a model shot differently (other aspect,
    // more margin) is scaled in the app to the same frame size (FOTO-2). It needs its measured frame width.
    const aspect = same(rows.map((r) => ratio(canvasOf(r) || sizeOf.get(r))), 'photo aspect', entry.model);
    if (entry.frame !== undefined && !(entry.frame > 0 && entry.frame < 1)) fail(entry.model + ': frame must be a fraction (0..1)');
    if (aspect !== 1 && entry.frame === undefined) {
      fail(entry.model + ': photos are not square (' + aspect + '), set "frame" (frame width / photo width, front view of the cover ' +
        'colour) in moloka-models.json so the app can scale them to the size of the others');
    }
    const photoFit = entry.frame !== undefined ? { frame: entry.frame, aspect } : undefined;

    return {
      id: entry.model.replace(/^([A-Z]+)(\d)/, '$1-$2').toLowerCase(),
      collection: config.collection,
      line: line ? line.id : null,
      name,
      shape: null,
      colors,
      photoFit,
      size,
      material: ['metal', 'tytan', 'plastik'].filter((w) => materials.has(w)).map((w) => MATERIAL[w]).join(' / '),
      gender: ['damskie', 'meskie'].filter((w) => genders.has(w)).map((w) => GENDER[w]).join(' & ') || null,
      price: config.demoPrice,
      isNew,
      sun,
      source: rows[0].strona.replace(/-c\d+$/i, '')
    };
  });

  const usedLines = config.lines.filter((l) => products.some((p) => p.line === l.id)).map((l) => ({ id: l.id, name: l.name }));
  const js =
    '/* GENERATED by tools/import-moloka.cjs from tools/moloka-models.json - do not edit by hand, run the tool again.\n' +
    ' * Real Moloka models with the manufacturer\'s photos and data (molokaeyewear.pl, FOTO-1 2026-11-29);\n' +
    ' * price and stock are demo values until the backend (D2). lines = sub-collections of Moloka. */\n' +
    '(function (root) {\n' +
    '  \'use strict\';\n' +
    '  var api = ' + JSON.stringify({ lines: usedLines, products }, null, 2).replace(/\n/g, '\n  ') + ';\n' +
    '  if (typeof module !== \'undefined\' && module.exports) module.exports = api;\n' +
    '  else root.IberMoloka = api;\n' +
    '})(this);\n';
  return { js, copies };
}

function sha256(file) {
  return require('node:crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function main() {
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  const [folder, catalogFile] = args.filter((a) => a !== '--check');
  if (!folder || !catalogFile) fail('usage: node tools/import-moloka.cjs <photo-folder> <catalog.json> [--check]');
  const { js, copies } = build(folder, catalogFile);
  for (const c of copies) if (sha256(c.from) !== c.sha) fail('source photo changed since FOTO-1: ' + c.from);
  // PNG photos (MR01-MR06, 1.3 MB each) become JPEGs (tools/png-to-jpg.ps1, one batch): the app gets the converted
  // file; --check converts again and compares, so a hand-edited photo is still found. JPEGs stay byte for byte.
  const tmp = copies.some((c) => c.convert) ? fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'import-moloka-')) : null;
  if (tmp) {
    const list = path.join(tmp, 'list.txt');
    copies.filter((c) => c.convert).forEach((c, i) => { c.made = path.join(tmp, i + '.jpg'); });
    fs.writeFileSync(list, copies.filter((c) => c.convert).map((c) => c.from + '|' + c.made + (c.canvas ? '|' + c.canvas.w + '|' + c.canvas.h : '')).join('\n') + '\n');
    const r = require('node:child_process').spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
      path.join(__dirname, 'png-to-jpg.ps1'), list], { encoding: 'utf8', windowsHide: true });
    if (r.status !== 0) fail('png-to-jpg.ps1 failed: ' + (r.stderr || r.error || r.status));
  }
  const problems = [];
  let copied = 0;
  for (const c of copies) {
    const source = c.made || c.from;
    const want = c.made ? sha256(c.made) : c.sha;
    if (fs.existsSync(c.to)) {
      if (sha256(c.to) !== want) problems.push('different photo already in the app: ' + path.relative(ROOT, c.to));
      continue;
    }
    if (check) { problems.push('missing photo: ' + path.relative(ROOT, c.to)); continue; }
    fs.copyFileSync(source, c.to, fs.constants.COPYFILE_EXCL);
    copied++;
  }
  if (tmp) {
    // only the files this run wrote, by name, then the (now empty) folder made by mkdtemp above
    for (const c of copies) if (c.made) fs.unlinkSync(c.made);
    fs.unlinkSync(path.join(tmp, 'list.txt'));
    fs.rmdirSync(tmp);
  }
  const current = fs.existsSync(OUT_JS) ? fs.readFileSync(OUT_JS, 'utf8') : null;
  if (current !== js) {
    if (check) problems.push('app/js/moloka.js is not what the tool generates');
    else fs.writeFileSync(OUT_JS, js);
  }
  if (problems.length) fail(problems.join('\n'));
  console.log('import-moloka: ' + (check ? 'up to date' : 'done') + ' - ' + copies.length + ' photos (' + copied + ' copied), app/js/moloka.js ' +
    (current === js ? 'unchanged' : 'written'));
}

main();
