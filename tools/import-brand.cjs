#!/usr/bin/env node
// Imports real models of a brand (manufacturer's photos and page data) into the app: Moloka (MOLOKA-5, FOTO-1 photos
// from molokaeyewear.pl), Success (SUCCESS-1, photos from moonlight.pl) and Bergman (BERGMAN-4, clip-on frames of bergman.pl;
// BERGMAN-SUN-1, its sunglasses: a second models file of the same collection).
//   node tools/import-brand.cjs <photo-folder> <catalog.json> [--models tools/<brand>-models.json] [--check]
// <photo-folder> = download result (index.csv + MARKA\MODEL\"MODEL KOLOR widok.jpg"), <catalog.json> = page data per
// colour page (FOTO-1: type, material, measurements, offer; SUCCESS-1: material, rim, gender, measurements, "Neu" flag).
// The selection is the models file (default tools/moloka-models.json); its "site" says how to read the page data
// ("moloka" default, "moonlight", "bergman", "bergman-sun"), "out" / "global" where the generated file goes (default app/js/moloka.js, IberMoloka).
// Writes the generated file and copies the photos to app/img/products/<model>-<colour>-<view>.jpg byte for byte
// (PNG photos converted to JPEG by tools/png-to-jpg.ps1, MOLOKA-6; spaces in a model name become "-").
// The first photo of every colour (the front view) also gets a thumbnail app/img/products/thumbs/<same name> (MINI-1,
// D19a): long side THUMB px, made by tools/resize-jpg.ps1 from the app photo; tiles, the Neu strip, colour swatches and
// cart lines load it and only ever show a colour's first photo, the product gallery loads the full photos (D26: the
// other views get no thumbnail, nothing would load it). CLIP-2: a clip-on model's tile also shows the colour's first clip
// photo, so that one gets a thumbnail too.
// Never overwrites a different existing photo or thumbnail; --check writes nothing and fails when the app is not up to
// date (also for a missing thumbnail or a file in thumbs/ that no photo has; thumbnails of the other brands are the ones
// their generated files in app/js load).
// D20a: what every conversion gave (converted PNG photos, thumbnails) is kept in tools/<brand>-made.json, written by the import;
// a run converts only what the app does not have with the recorded sha yet, --check converts nothing (the JPEG bytes of
// GDI+ may differ on another station or Windows version) and compares the app files with the record.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const OUT_IMG = path.join(ROOT, 'app', 'img', 'products');
const OUT_THUMB = path.join(OUT_IMG, 'thumbs');
// a phone tile is ~200 CSS px wide at 3 device pixels per CSS pixel; on a computer ~250 px at 2x
const THUMB = 600;

// photo order on the product page (the first one is the tile picture) and German alt text per view (FOTO-1 names)
// set = the frame with its accessories (strap, spare temples), third photo of some Success kids' frames (SUCCESS-1)
const VIEWS = ['front', 'links', 'rechts', 'seite', 'perspektive', 'detail', 'set'];
const VIEW_ALT = {
  front: 'Vorderansicht',
  links: 'Ansicht links',
  rechts: 'Ansicht rechts',
  seite: 'Seitenansicht',
  perspektive: 'Ansicht von oben',
  detail: 'Detail',
  set: 'Lieferumfang'
};
// a view may name what is on the frame: "front clip" = with its sun clip (CLIP-1), alt "... mit Sonnenclip". A clip view comes
// right after the same view without it
// BERGMAN-SUN-1: "front kette" = a sunglasses frame with the chain bergman.pl shows it with (9 colours), alt "... mit Kette"
const VIEW_EXTRA = { clip: ' mit Sonnenclip', kette: ' mit Kette' };
// or show an accessory ALONE, without the frame: its alt names the accessory instead of the view. "front nachtclip" = the
// night-driving clip sold for an extra price (BERGMAN-4, FILIP 2026-11-30 19:38), bergman.pl's photo is the yellow clip alone -
// no temples, no nose pads (D33). Accessory views come last, after everything that is in the box
const ACCESSORY_ALT = { nachtclip: 'Nachtfahrclip (gegen Aufpreis)' };
// "plastik" frames are acetate; FILIP wants "Acetat" (trade term, same as the other collections in data.js), not "Kunststoff".
// Any metal of a maker is "Edelstahl" in the app, never "Metall" (MAT-2, FILIP 2026-11-30 14:55-14:57: every brand).
const MATERIAL = { metal: 'Edelstahl', plastik: 'Acetat', tytan: 'Titan' };
const GENDER = { damskie: 'Damen', meskie: 'Herren' };
// moonlight.pl (German pages): the site's own words; only values seen on the site so far, anything new stops the import
// so a person decides (a sunglasses type, another rim). Success "Kunststoff" = "Kunststoff - TR-90" (FILIP 2026-11-30
// 13:57-13:58, P27: their plastic frames are as a rule TR-90, not acetate; MAT-1 "Acetat" is for Moloka's "plastik");
// the site's "PEBAX" (JO 6750) is shown as "Kunststoff - TR-90" too (MAT-3, FILIP 2026-11-30 15:43). Metal = "Edelstahl" as at Moloka (MAT-2), whichever word the site uses.
// SUCCESS-2: "TR90" (GF RBS 6758) is the same TR-90; "Acetat" (KA RBS 6761) stays "Acetat". A model whose material FILIP
// knows better than the site has "material" in its models file entry (6758-6761, 6717, 6720 = "Acetat", FILIP 16:21/16:27).
// Rim "Magnetclip" (page 5: GLN XS 6731, CN XS 6728, GA XS 6729, DW XS 6730) = a full rim sold with a magnetic sun
// clip: the model must have a "<view> clip" photo (clipOn, CLIP-1), and a clip photo needs the "Magnetclip" page.
// SUCCESS-3 (pages 6-9, FILIP 2026-11-30 17:03): "Titan" (YS 5884) = the app's "Titan" (Moloka "tytan"); type
// "Sonnenbrillen" (the 9 kids' OKS models) = sunglasses, sun: true -> "Sonnenbrille" as at Moloka (P31, default "tak").
const MOONLIGHT = {
  material: { Kunststoff: 'Kunststoff - TR-90', PEBAX: 'Kunststoff - TR-90', TR90: 'Kunststoff - TR-90', Acetat: 'Acetat',
    Metall: 'Edelstahl', Edelstahl: 'Edelstahl', Titan: 'Titan' },
  gender: { Kinder: 'Kinder' },
  rim: ['Vollrand', 'Magnetclip', 'Sonnenbrillen'],
  clipRim: 'Magnetclip',
  sunRim: 'Sonnenbrillen'
};
// bergman.pl (BERGMAN-4, Polish filter words of the clip-on listing, one per colour): "Metal" = "Edelstahl" (MAT-2), "TR" =
// TR-90 as at Success, "Płyta" (sheet acetate) = "Acetat" as Moloka's "plastik", "Ultem" stays "Ultem"; "unisex" = the
// app's "Damen & Herren" (Moloka "damskie meskie"), "dziecięce" = "Kinder" (Success). Rim "ramka" (full rim) / "żyłka"
// (nylor) is not shown in the app, like Success "Vollrand". Anything new stops the import.
// BERGMAN-SUN-1: "TPEE" (only the 9 Orange kids' sunglasses, a soft thermoplastic elastomer) = "Kunststoff - TPEE", named like
// TR-90 (S1's default of the question to FILIP 2026-12-04, until he says otherwise)
const BERGMAN = {
  material: { Metal: 'Edelstahl', TR: 'Kunststoff - TR-90', 'Płyta': 'Acetat', Ultem: 'Ultem', TPEE: 'Kunststoff - TPEE' },
  gender: { damskie: 'Damen', 'męskie': 'Herren', unisex: 'Damen & Herren', 'dziecięce': 'Kinder' },
  rim: ['ramka', 'żyłka']
};
// the words a models file "material" may set: the ones the import itself writes (no free text in the app)
const APP_MATERIALS = new Set([...Object.values(MATERIAL), ...Object.values(MOONLIGHT.material), ...Object.values(BERGMAN.material)]);

// the generated file's comment per site (the Moloka text is the one moloka.js has had since MOLOKA-5)
const HEADER = {
  moloka: ' * Real Moloka models with the manufacturer\'s photos and data (molokaeyewear.pl, FOTO-1 2026-11-29);\n' +
    ' * price and stock are demo values until the backend (D2). lines = sub-collections of Moloka. */\n',
  moonlight: ' * Real models with the manufacturer\'s photos and data (moonlight.pl, SUCCESS-1 2026-11-30);\n' +
    ' * price and stock are demo values until the backend (D2). */\n',
  bergman: ' * Real Bergman clip-on models with the manufacturer\'s photos and data (bergman.pl, BERGMAN-4 2026-11-30);\n' +
    ' * price and stock are demo values until the backend (D2). lines = the Bergman group\'s collections. */\n',
  'bergman-sun': ' * Real Bergman sunglasses with the manufacturer\'s photos and data (bergman.pl/ss-all-pl, BERGMAN-SUN-1 2026-12-04);\n' +
    ' * price and stock are demo values until the backend (D2). lines = the Bergman group\'s collections. */\n'
};

function loadConfig(file) {
  const config = JSON.parse(fs.readFileSync(file, 'utf8'));
  config.file = file;
  config.site = config.site || 'moloka';
  config.out = config.out || 'app/js/moloka.js';
  config.global = config.global || 'IberMoloka';
  if (!HEADER[config.site]) fail(path.basename(file) + ': unknown site "' + config.site + '"');
  if (!/^[A-Za-z]+$/.test(config.global)) fail(path.basename(file) + ': global must be a plain name');
  if (!/^app\/js\/[a-z]+\.js$/.test(config.out)) fail(path.basename(file) + ': out must be app/js/<name>.js');
  return config;
}

// every brand's models file (tools/*-models.json): the thumbnails of the other brands are not "unused"
function allConfigs() {
  return fs.readdirSync(__dirname).filter((f) => /-models\.json$/.test(f)).sort().map((f) => loadConfig(path.join(__dirname, f)));
}

// a failure the tool reports in one line: thrown, never process.exit here, so that withTempFolder still cleans up on the
// way out also when it comes from deep inside the work (D38b: placeAll -> allConfigs -> loadConfig of a bad models file);
// the command line prints it and exits 1 (bottom of this file)
class ImportError extends Error {}

function fail(msg) {
  throw new ImportError(msg);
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
  if (!VIEWS.includes(base) || (extra && !VIEW_EXTRA[extra] && !ACCESSORY_ALT[extra]) || view.split(' ').length > 2) return null;
  if (ACCESSORY_ALT[extra]) return VIEWS.length * 2 + VIEWS.indexOf(base);
  return VIEWS.indexOf(base) * 2 + (extra ? 1 : 0);
}

// Moloka pages (FOTO-1, Polish words): material "metal plastik", type "damskie przeciwsloneczne", offer "new"
function molokaFacts(pages, model) {
  const materials = new Set();
  const genders = new Set();
  let sun = false;
  let isNew = false;
  for (const p of pages) {
    for (const word of (p.material || '').split(' ').filter(Boolean)) {
      if (!MATERIAL[word]) fail(model + ': unknown material "' + word + '"');
      materials.add(word);
    }
    for (const word of (p.type || '').split(' ').filter(Boolean)) {
      if (word === 'przeciwsloneczne') sun = true;
      else if (GENDER[word]) genders.add(word);
      else fail(model + ': unknown type "' + word + '"');
    }
    if (/\bnew\b/.test(p.offer || '')) isNew = true;
  }
  if (!materials.size) fail(model + ': no material on the site');
  return {
    material: ['metal', 'tytan', 'plastik'].filter((w) => materials.has(w)).map((w) => MATERIAL[w]).join(' / '),
    gender: ['damskie', 'meskie'].filter((w) => genders.has(w)).map((w) => GENDER[w]).join(' & ') || null,
    sun,
    isNew
  };
}

// moonlight.pl pages (SUCCESS-1, German): one material, rim type and gender per colour page, isNew = the "Neu" flag;
// sun = every colour page says "Sonnenbrillen" (only some = stop, like "Magnetclip"); a new rim / material word stops the import
function moonlightFacts(pages, model) {
  const materials = [];
  const genders = [];
  let isNew = false;
  for (const p of pages) {
    if (!MOONLIGHT.material[p.material]) fail(model + ': unknown material "' + p.material + '"');
    if (!MOONLIGHT.gender[p.gender]) fail(model + ': unknown gender "' + p.gender + '"');
    if (!MOONLIGHT.rim.includes(p.rim)) fail(model + ': unknown rim type "' + p.rim + '"');
    // by the app's word: "Metall" and "Edelstahl" pages of one model are one material
    if (!materials.includes(MOONLIGHT.material[p.material])) materials.push(MOONLIGHT.material[p.material]);
    if (!genders.includes(p.gender)) genders.push(p.gender);
    if (p.isNew) isNew = true;
  }
  const clipRims = pages.filter((p) => p.rim === MOONLIGHT.clipRim).length;
  if (clipRims && clipRims !== pages.length) fail(model + ': only some colour pages say "' + MOONLIGHT.clipRim + '"');
  const sunRims = pages.filter((p) => p.rim === MOONLIGHT.sunRim).length;
  if (sunRims && sunRims !== pages.length) fail(model + ': only some colour pages say "' + MOONLIGHT.sunRim + '"');
  return {
    material: materials.join(' / '),
    gender: genders.map((w) => MOONLIGHT.gender[w]).join(' & '),
    sun: sunRims > 0,
    isNew,
    clipRim: clipRims > 0
  };
}

// bergman.pl colours (BERGMAN-4, download.cjs): one material, gender and rim word per colour (the listing's filters), isNew =
// "Nowość"; every colour of the clip-on listing comes with its sun clip (clipRim), nightClip = the night-driving clip of
// every colour (only some = stop, like "Magnetclip")
function bergmanFacts(pages, model) {
  const materials = [];
  const genders = [];
  for (const p of pages) {
    if (!BERGMAN.material[p.material]) fail(model + ': unknown material "' + p.material + '"');
    if (!BERGMAN.gender[p.gender]) fail(model + ': unknown gender "' + p.gender + '"');
    if (!BERGMAN.rim.includes(p.rim)) fail(model + ': unknown rim type "' + p.rim + '"');
    if (!p.clips || !p.clips.length) fail(model + ' ' + p.colour + ': no sun clip on the site');
    if (!materials.includes(BERGMAN.material[p.material])) materials.push(BERGMAN.material[p.material]);
    if (!genders.includes(BERGMAN.gender[p.gender])) genders.push(BERGMAN.gender[p.gender]);
  }
  const nights = pages.filter((p) => p.nightClip).length;
  if (nights && nights !== pages.length) fail(model + ': only some colours have the night-driving clip');
  return {
    material: materials.join(' / '),
    gender: genders.join(' & '),
    sun: false,
    isNew: pages.some((p) => p.isNew),
    clipRim: true,
    nightClip: nights > 0
  };
}

// bergman.pl sunglasses (BERGMAN-SUN-1, the ss-all-pl listing): the same filter words as the clip-on listing, but no clip
// on any colour (a clip = stop: it would belong to the clip-on list); every model is sunglasses (sun -> "Sonnenbrille")
function bergmanSunFacts(pages, model) {
  const materials = [];
  const genders = [];
  for (const p of pages) {
    if (!BERGMAN.material[p.material]) fail(model + ': unknown material "' + p.material + '"');
    if (!BERGMAN.gender[p.gender]) fail(model + ': unknown gender "' + p.gender + '"');
    if (!BERGMAN.rim.includes(p.rim)) fail(model + ': unknown rim type "' + p.rim + '"');
    if ((p.clips && p.clips.length) || p.nightClip) fail(model + ' ' + p.colour + ': a clip on the sunglasses listing');
    if (!materials.includes(BERGMAN.material[p.material])) materials.push(BERGMAN.material[p.material]);
    if (!genders.includes(BERGMAN.gender[p.gender])) genders.push(BERGMAN.gender[p.gender]);
  }
  return {
    material: materials.join(' / '),
    gender: genders.join(' & '),
    sun: true,
    isNew: pages.some((p) => p.isNew)
  };
}

const FACTS = { moloka: molokaFacts, moonlight: moonlightFacts, bergman: bergmanFacts, 'bergman-sun': bergmanSunFacts };
// both bergman.pl lists: the site's collection is the app's line, the line is part of the name and of the id
const BERGMAN_SITES = ['bergman', 'bergman-sun'];

function build(folder, catalogFile, config) {
  const modelsFile = path.basename(config.file);
  const index = readIndex(folder);
  const pages = new Map(JSON.parse(fs.readFileSync(catalogFile, 'utf8')).filter((p) => p && p.url).map((p) => [p.url, p]));
  const lineBySource = new Map(config.lines.map((l) => [l.source, l]));
  // the app shows the models in the manufacturer's order (index.csv = site order, newest first; FILIP 2026-11-29 13:56)
  const siteOrder = [...new Set(index.map((r) => r.model))];
  const wanted = config.models.map((m) => m.model);
  if (new Set(wanted).size !== wanted.length) fail('a model is listed twice in ' + modelsFile);
  // MOLOKA-11 (FILIP 2026-12-04 18:47 "dodaj", 18:51 "tak"): "gone": true = a model the maker took off its site (its pages are no
  // longer in the listing, only in the 2026-11-29 index.csv). It is not in today's site order, so it goes AFTER every model that
  // is, in index.csv order among its own kind; it must have "unavailable" colours (the colours that are gone), at least one
  for (const m of config.models) {
    if (m.gone !== undefined && m.gone !== true) fail(m.model + ': "gone" must be true');
    if (m.gone && !(Array.isArray(m.unavailable) && m.unavailable.length)) fail(m.model + ': "gone" needs "unavailable" colours');
  }
  const goneOf = new Set(config.models.filter((m) => m.gone).map((m) => m.model));
  const byIndex = (a, b) => siteOrder.indexOf(a) - siteOrder.indexOf(b);
  const sorted = [...wanted.filter((m) => !goneOf.has(m)).sort(byIndex), ...wanted.filter((m) => goneOf.has(m)).sort(byIndex)];
  if (wanted.join() !== sorted.join()) fail(modelsFile + ' is not in site order (index.csv; "gone" models last), expected: ' + sorted.join(', '));
  const copies = [];
  const products = config.models.map((entry) => {
    const rows = index.filter((r) => r.model === entry.model);
    if (!rows.length) fail(entry.model + ': not in index.csv');
    const brand = same(rows.map((r) => r.marka), 'brand', entry.model);
    let line = null;
    let name = entry.model; // moonlight: the model as the site writes it ("GP XS 6769")
    // Moloka: "SATURA MM2629"; Bergman (BERGMAN-4): the collection on the site is the line, "NORDIK NC722"
    if (config.site === 'moloka' || BERGMAN_SITES.includes(config.site)) {
      const source = entry.line || same(rows.map((r) => r.linia), 'line', entry.model) || (brand !== 'MOLOKA' ? brand : '');
      line = source ? lineBySource.get(source) : null;
      if (source && !line) fail(entry.model + ': line "' + source + '" is not in ' + modelsFile + ' lines');
      name = (line ? source : brand) + ' ' + entry.model;
    }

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
    const facts = FACTS[config.site](colourPages, entry.model);
    // SUCCESS-2: "material" in the models file = FILIP's word over the site's (KB RBS 6759 "Kunststoff" on the site is
    // acetate, FILIP 2026-11-30 16:27); only an app word, and refused when the site already gives it (like "size")
    if (entry.material !== undefined) {
      if (!APP_MATERIALS.has(entry.material)) fail(entry.model + ': material "' + entry.material + '" is not one of ' + [...APP_MATERIALS].join(', '));
      if (entry.material === facts.material) fail(entry.model + ': "material" ' + entry.material + ' is what the site says - remove it');
      facts.material = entry.material;
    }
    const clipOn = rows.some((r) => r.widok.split(' ')[1] === 'clip');
    if (config.site === 'moonlight' && facts.clipRim !== clipOn) {
      fail(entry.model + (clipOn ? ': a clip photo, but the site does not say "' : ': the site says "') + MOONLIGHT.clipRim +
        (clipOn ? '"' : '", but no "<view> clip" photo (agents/chat/artefakty/SUCCESS-2/clip-views.cjs)'));
    }
    // BERGMAN-4: every colour shows the frame with its sun clip, and the night-driving clip photo exactly where the site
    // sells that clip (FILIP 19:38: the sun clip is included, the night clip costs extra)
    if (config.site === 'bergman') {
      for (const [i, code] of codes.entries()) {
        const views = rows.filter((r) => r.kolor === code).map((r) => r.widok);
        if (!views.includes('front clip')) fail(entry.model + ' ' + code + ': no "front clip" photo');
        if (views.includes('front nachtclip') !== Boolean(colourPages[i].nightClip)) {
          fail(entry.model + ' ' + code + ': the "front nachtclip" photo and the site\'s night-driving clip disagree');
        }
      }
    }
    if (config.site !== 'bergman' && rows.some((r) => r.widok.split(' ')[1] === 'nachtclip')) {
      fail(entry.model + ': a "nachtclip" photo, but only bergman.pl sells a night-driving clip');
    }
    // BERGMAN-SUN-1: sunglasses never show a sun clip; the chain photos only on bergman.pl's sunglasses (9 colours on 2026-12-04)
    if (config.site === 'bergman-sun' && clipOn) fail(entry.model + ': a "<view> clip" photo on the sunglasses list');
    if (config.site !== 'bergman-sun' && rows.some((r) => r.widok.split(' ')[1] === 'kette')) {
      fail(entry.model + ': a "kette" photo, but only bergman.pl sunglasses are shown with a chain');
    }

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

    // MOLOKA-10 (FILIP 2026-12-04 18:41 "zostawiamy stare kolory, ale podajemy ze nicht verfuegbar", "musimy miec taka baze tez
    // wyprzedanych modeli"): "unavailable" = colours the maker no longer lists on its site; they stay in the app with stock 'out'
    // ("Derzeit nicht verfügbar", no ordering). Only colours the model has photos for.
    const unavailable = entry.unavailable || [];
    if (!Array.isArray(unavailable) || !unavailable.length && entry.unavailable !== undefined) fail(entry.model + ': "unavailable" must be a list of colour codes');
    for (const c of unavailable) if (!codes.includes(c)) fail(entry.model + ': "unavailable" colour ' + c + ' has no photos');
    if (new Set(unavailable).size !== unavailable.length) fail(entry.model + ': "unavailable" lists a colour twice');
    const colors = codes.map((code) => {
      const shots = rows.filter((r) => r.kolor === code).map((r) => {
        const key = viewKey(r.widok);
        if (key === null) fail(entry.model + ' ' + code + ': unknown view "' + r.widok + '"');
        return { row: r, key };
      }).sort((a, b) => a.key - b.key);
      // CLIP-2 (FILIP 2026-12-04 21:26/21:27): a clip-on model's tile slides to the colour's first clip photo, so that one
      // gets a thumbnail too (the clip view comes right after the same view without it: the second photo)
      const firstClip = shots.findIndex(({ row }) => row.widok.split(' ')[1] === 'clip');
      const photos = shots.map(({ row }, n) => {
        const file = (entry.model + '-' + code + '-' + row.widok).replace(/\s+/g, '-').toLowerCase() + '.jpg';
        // thumbnails only for what small pictures show (D26): a colour's first photo (tiles, Neu, swatches, cart) and the
        // first clip photo of a clip-on model (CLIP-2 tile); the product gallery loads the full photos
        const thumb = n === 0 || n === firstClip;
        copies.push({ from: path.join(folder, row.plik), to: path.join(OUT_IMG, file), sha: row.sha256, convert: /\.png$/i.test(row.plik),
          canvas: canvasOf(row), thumb });
        const [base, extra] = row.widok.split(' ');
        const photo = { src: 'img/products/' + file };
        if (thumb) photo.thumb = 'img/products/thumbs/' + file;
        photo.alt = name + ' ' + code + ' – ' + (ACCESSORY_ALT[extra] || VIEW_ALT[base] + (VIEW_EXTRA[extra] || ''));
        return photo;
      });
      return { key: code.toLowerCase(), name: code, hex: null, stock: unavailable.includes(code) ? 'out' : 'in', photos };
    });

    // Most photos are 1920x1920 with the frame across ~89 % of the width; a model shot differently (other aspect,
    // more margin) is scaled in the app to the same frame size (FOTO-2). It needs its measured frame width.
    // MOLOKA-11: the site's photos of MQ6673A C3 are 2.62 / 2.64 / 2.37 / 2.48 : 1 (cut by hand, not by one template): "aspect" in the
    // models file = the aspect of the cover colour's front photo then; it is only asked for when the views differ, and must be one
    // of them (like "size", never replacing what the photos agree on)
    const aspects = [...new Set(rows.map((r) => ratio(canvasOf(r) || sizeOf.get(r))))];
    let aspect;
    if (entry.aspect !== undefined) {
      if (aspects.length < 2) fail(entry.model + ': "aspect" is set but the photos agree - remove it');
      if (!aspects.includes(entry.aspect)) fail(entry.model + ': "aspect" ' + entry.aspect + ' is the aspect of no photo (' + aspects.join(', ') + ')');
      aspect = entry.aspect;
    } else {
      aspect = same(aspects, 'photo aspect', entry.model);
    }
    if (entry.frame !== undefined && !(entry.frame > 0 && entry.frame < 1)) fail(entry.model + ': frame must be a fraction (0..1)');
    if (aspect !== 1 && entry.frame === undefined) {
      fail(entry.model + ': photos are not square (' + aspect + '), set "frame" (frame width / photo width, front view of the cover ' +
        'colour) in ' + modelsFile + ' so the app can scale them to the size of the others');
    }
    const photoFit = entry.frame !== undefined ? { frame: entry.frame, aspect } : undefined;

    // MM2629 -> mm-2629 (Moloka); GP XS 6769 -> gp-xs-6769 (moonlight); Bergman: line + model, NC722 -> nordik-nc722
    // (5978 alone would be a bare number, NC... would look like the demo NCE ids nc-501)
    const id = config.site === 'moloka' ? entry.model.replace(/^([A-Z]+)(\d)/, '$1-$2').toLowerCase()
      : BERGMAN_SITES.includes(config.site) ? line.id + '-' + entry.model.toLowerCase()
        : entry.model.replace(/\s+/g, '-').toLowerCase();
    const product = {
      id,
      collection: config.collection,
      line: line ? line.id : null,
      name,
      shape: null,
      colors,
      photoFit,
      size,
      material: facts.material,
      gender: facts.gender,
      price: config.demoPrice,
      isNew: facts.isNew,
      sun: facts.sun,
      // CLIP-1 (FILIP 2026-11-30 12:26): a frame sold with a sun clip; the manufacturer shows it with the clip on in
      // extra "<view> clip" photos, so one such photo in any colour makes the model clip-on
      clipOn,
      // Moloka: the model's page without the colour suffix; moonlight and bergman.pl have no model page: the first colour's page
      source: config.site === 'moloka' ? rows[0].strona.replace(/-c\d+$/i, '') : colourPages[0].url
    };
    // BERGMAN-4: a night-driving clip for an extra price (FILIP 19:38); only set when true, so Moloka / Success stay as generated
    if (facts.nightClip) product.nightClip = true;
    return product;
  });

  const usedLines = config.lines.filter((l) => products.some((p) => p.line === l.id)).map((l) => ({ id: l.id, name: l.name }));
  const js =
    '/* GENERATED by tools/import-brand.cjs from tools/' + modelsFile + ' - do not edit by hand, run the tool again.\n' +
    HEADER[config.site] +
    '(function (root) {\n' +
    '  \'use strict\';\n' +
    '  var api = ' + JSON.stringify({ lines: usedLines, products }, null, 2).replace(/\n/g, '\n  ') + ';\n' +
    '  if (typeof module !== \'undefined\' && module.exports) module.exports = api;\n' +
    '  else root.' + config.global + ' = api;\n' +
    '})(this);\n';
  return { js, copies, products };
}

// BERGMAN-SUN-1: two models files may now fill one collection (Bergman clip-ons and sunglasses), so a product id or a photo file
// name of this models file must not be one another generated file (or a demo product of data.js) already has: refused, never
// shared or overwritten. others = [{ name, ids: Set, files: Set }] (otherBrands)
function checkClashes(products, others) {
  for (const p of products) {
    for (const o of others) if (o.ids.has(p.id)) fail(p.id + ': product id already in ' + o.name);
    for (const c of p.colors) {
      for (const ph of c.photos) {
        const file = ph.src.replace(/^img\/products\//, '');
        for (const o of others) if (o.files.has(file)) fail(p.id + ': photo ' + file + ' already in ' + o.name);
      }
    }
  }
}

// the ids and photo files of every other brand's generated file and the demo product ids of app/js/data.js
function otherBrands(config) {
  const others = [];
  for (const other of allConfigs()) {
    if (other.out === config.out) continue;
    const file = path.join(ROOT, other.out);
    if (!fs.existsSync(file)) continue;
    const text = fs.readFileSync(file, 'utf8');
    const api = JSON.parse(/var api = ([\s\S]*?);\n {2}if \(typeof module/.exec(text)[1]);
    others.push({
      name: other.out,
      ids: new Set(api.products.map((p) => p.id)),
      files: new Set([...text.matchAll(/"img\/products\/([^"/]+)"/g)].map((m) => m[1]))
    });
  }
  const data = fs.readFileSync(path.join(ROOT, 'app', 'js', 'data.js'), 'utf8');
  others.push({ name: 'app/js/data.js', ids: new Set([...data.matchAll(/\bp\('([^']+)'/g)].map((m) => m[1])), files: new Set() });
  return others;
}

function sha256(file) {
  return require('node:crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function main() {
  const args = process.argv.slice(2);
  const usage = 'usage: node tools/import-brand.cjs <photo-folder> <catalog.json> [--models tools/<brand>-models.json] [--check]';
  const check = args.includes('--check');
  let modelsFile = path.join(__dirname, 'moloka-models.json');
  const rest = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--check') continue;
    if (args[i] === '--models') {
      if (!args[i + 1]) fail(usage);
      modelsFile = path.resolve(args[++i]);
    } else if (args[i].startsWith('--')) fail('unknown option ' + args[i] + '\n' + usage);
    else rest.push(args[i]);
  }
  const [folder, catalogFile] = rest;
  if (!folder || !catalogFile || rest.length > 2) fail(usage);
  // only a models file next to this tool: the thumbnail check below knows the brands by tools/*-models.json
  if (path.dirname(modelsFile) !== __dirname || !/-models\.json$/.test(modelsFile)) fail('--models must be tools/<brand>-models.json');
  const config = loadConfig(modelsFile);
  const OUT_JS = path.join(ROOT, config.out);
  const outName = config.out;
  const { js, copies, products } = build(folder, catalogFile, config);
  checkClashes(products, otherBrands(config));
  for (const c of copies) if (sha256(c.from) !== c.sha) fail('source photo changed since it was downloaded: ' + c.from);
  // PNG photos (MR01-MR06, 1.3 MB each) become JPEGs (tools/png-to-jpg.ps1, one batch): the app gets the converted
  // file. JPEGs stay byte for byte. Thumbnails: resize-jpg.ps1, one batch. What a conversion gave is kept in
  // tools/<brand>-made.json (D20a); --check compares the app files with it and never converts (another station or
  // Windows version may encode other JPEG bytes from the same pixels), so a hand-edited photo is still found.
  const madeFile = madeFileOf(config);
  const madeName = path.relative(ROOT, madeFile).replace(/\\/g, '/');
  const madeText = fs.existsSync(madeFile) ? fs.readFileSync(madeFile, 'utf8') : null;
  const record = madeText === null ? {} : readMade(madeText, madeName);
  const { problems, copied, thumbs, converted, withThumb, made } = withTempFolder('import-brand-', (inTmp) => placeAll(copies, config, check, inTmp, record));
  const current = fs.existsSync(OUT_JS) ? fs.readFileSync(OUT_JS, 'utf8') : null;
  if (current !== js) {
    if (check) problems.push(outName + ' is not what the tool generates');
    else fs.writeFileSync(OUT_JS, js);
  }
  const madeNew = madeJson(made);
  if (madeText !== madeNew) {
    if (check) problems.push(madeName + ' is not what the tool generates (an entry no photo of the models file has, or not written by the tool)');
    else fs.writeFileSync(madeFile, madeNew);
  }
  if (problems.length) fail(problems.join('\n'));
  console.log('import-brand: ' + (check ? 'up to date' : 'done') + ' - ' + copies.length + ' photos (' + copied + ' copied), ' + withThumb.length + ' thumbnails (' + thumbs + ' written), ' +
    converted + ' conversions, ' + outName + ' ' + (current === js ? 'unchanged' : 'written') + ', ' + madeName + ' ' + (madeText === madeNew ? 'unchanged' : 'written'));
}

// D20a: tools/<brand>-made.json next to tools/<brand>-models.json - for every file of the app the tool made (a converted PNG
// photo, a thumbnail): what it was made from ("from" = script, its sha, the input's sha, the parameters) and the sha of the
// result. Written by the import, never by hand; one entry per made file of the models file, keys sorted.
function madeFileOf(config) {
  return config.file.replace(/-models\.json$/, '-made.json');
}

function readMade(text, name) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    fail(name + ': not JSON (' + e.message + ')');
  }
  const files = data && data.files;
  if (!files || typeof files !== 'object' || Array.isArray(files)) fail(name + ': no "files" object');
  for (const [file, e] of Object.entries(files)) {
    if (!e || typeof e.from !== 'string' || !/^[0-9a-f]{64}$/.test(e.sha)) fail(name + ': bad entry ' + file);
  }
  return files;
}

function madeJson(made) {
  const files = {};
  for (const k of Object.keys(made).sort()) files[k] = made[k];
  return JSON.stringify({
    comment: 'GENERATED by tools/import-brand.cjs (D20a) - do not edit by hand. Every app file the import made by conversion: "from" = script ' +
      '(sha256 of its text, first 12) + sha256 of the input + parameters, "sha" = sha256 of the result. --check compares the app with this and converts nothing.',
    files
  }, null, 2) + '\n';
}

// a script's identity in a "from": its name and the first 12 hex of the sha256 of its text with LF line ends (a changed
// script = every entry it made is out of date, the import makes them again)
function scriptId(name) {
  const text = fs.readFileSync(path.join(__dirname, name), 'utf8').replace(/\r\n/g, '\n');
  return name + '@' + require('node:crypto').createHash('sha256').update(text).digest('hex').slice(0, 12);
}

// D20b: runs work(inTmp) in a new folder from mkdtemp; inTmp(name) gives the path of a file in it and remembers the name.
// Afterwards - also when work throws - only the remembered files are removed, by name, then the folder with rmdirSync
// (never a recursive remove: agents/kit/protokol/kasowanie.md). A file nobody named keeps the folder: a warning, not an error.
function withTempFolder(prefix, work) {
  const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), prefix));
  const named = new Set();
  const inTmp = (name) => {
    const file = path.join(tmp, name);
    named.add(file);
    return file;
  };
  try {
    return work(inTmp);
  } finally {
    for (const file of named) if (fs.existsSync(file)) fs.unlinkSync(file);
    try {
      fs.rmdirSync(tmp);
    } catch (e) {
      console.error('import-brand: warning - temporary folder left in place (' + e.code + '): ' + tmp);
    }
  }
}

// what placeAll does to the outside world; tests pass their own (test/import.test.cjs: app files in memory, a fake script)
const REAL_IO = {
  ps(script, list) {
    const r = require('node:child_process').spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
      path.join(__dirname, script), list], { encoding: 'utf8', windowsHide: true });
    if (r.status !== 0) throw new ImportError(script + ' failed: ' + (r.stderr || r.error || r.status));
  },
  sha256: (file) => sha256(file),
  exists: (file) => fs.existsSync(file),
  copy: (from, to) => fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL),
  mkdir: (dir) => fs.mkdirSync(dir),
  readdir: (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir) : [])
};

// app path of a file in app/, as the generated files and the made record name it (img/products/...)
function appKey(file) {
  return path.relative(path.join(ROOT, 'app'), file).replace(/\\/g, '/');
}

// makes the converted photos and the thumbnails the app does not have yet in the temporary folder, then places them in
// the app (or, with --check, only compares); returns what main reports and the new made record (D20a).
// A made file is taken as it is when record has the same "from" for it and the app file has the recorded sha - nothing is
// converted. --check never converts: a made file without a record entry with the same "from" is a problem.
function placeAll(copies, config, check, inTmp, record, io = REAL_IO) {
  const png = scriptId('png-to-jpg.ps1');
  const resize = scriptId('resize-jpg.ps1');
  const problems = [];
  let converted = 0;
  // { want: sha the app file must have (null = unknown, already a problem), make: convert it in this run }
  const plan = (to, from, what) => {
    const e = record[appKey(to)];
    const same = e && e.from === from ? e : null;
    if (check) {
      if (!same) problems.push('no recorded ' + what + ' for ' + path.relative(ROOT, to) + ' (the import without --check makes it)');
      return { want: same ? same.sha : null, make: false };
    }
    return { want: same ? same.sha : null, make: !(same && io.exists(to) && io.sha256(to) === same.sha) };
  };
  const run = (script, file, list) => {
    if (!list.length) return;
    fs.writeFileSync(inTmp(file), list.join('\n') + '\n');
    io.ps(script, inTmp(file));
    converted += list.length;
  };

  copies.forEach((c, i) => {
    c.i = i;
    if (!c.convert) { c.want = c.sha; return; }
    c.recipe = png + ' ' + c.sha + (c.canvas ? ' canvas ' + c.canvas.w + 'x' + c.canvas.h : '');
    const p = plan(c.to, c.recipe, 'conversion');
    c.want = p.want;
    if (p.make) c.made = inTmp(i + '.jpg');
  });
  const pngs = copies.filter((c) => c.made);
  run('png-to-jpg.ps1', 'png.txt', pngs.map((c) => c.from + '|' + c.made + (c.canvas ? '|' + c.canvas.w + '|' + c.canvas.h : '')));
  for (const c of pngs) c.want = io.sha256(c.made);

  const withThumb = copies.filter((c) => c.thumb);
  for (const c of withThumb) {
    c.thumbTo = path.join(OUT_THUMB, path.basename(c.to));
    if (c.want === null) continue; // the photo itself has no record (--check), its problem is reported
    // the thumbnail is made from the photo the app gets: its sha is part of "from"
    c.thumbRecipe = resize + ' ' + c.want + ' long ' + THUMB;
    const p = plan(c.thumbTo, c.thumbRecipe, 'thumbnail');
    c.thumbWant = p.want;
    if (p.make) c.thumbMade = inTmp(c.i + '-thumb.jpg');
  }
  const small = withThumb.filter((c) => c.thumbMade);
  // source = the converted JPEG of this run, the app photo (a PNG's conversion taken from the record, its sha checked above)
  // or the manufacturer's JPEG
  run('resize-jpg.ps1', 'thumbs.txt', small.map((c) => (c.made || (c.convert ? c.to : c.from)) + '|' + c.thumbMade + '|' + THUMB));
  for (const c of small) c.thumbWant = io.sha256(c.thumbMade);

  let copied = 0;
  let thumbs = 0;
  const place = (source, to, want, what) => {
    if (io.exists(to)) {
      if (io.sha256(to) !== want) problems.push('different ' + what + ' already in the app: ' + path.relative(ROOT, to));
      return 0;
    }
    if (check) { problems.push('missing ' + what + ': ' + path.relative(ROOT, to)); return 0; }
    io.copy(source, to);
    return 1;
  };
  if (!check && !io.exists(OUT_THUMB)) io.mkdir(OUT_THUMB);
  for (const c of copies) {
    if (c.want !== null) copied += place(c.made || c.from, c.to, c.want, 'photo');
    if (c.thumb && c.thumbWant != null) thumbs += place(c.thumbMade, c.thumbTo, c.thumbWant, 'thumbnail');
  }

  // the new record: an entry for every made file the app now has with the sha of "from"; any other made file of the models
  // file keeps its old entry (its problem is reported above), entries of files the models file no longer has are dropped
  const made = {};
  const keep = (to, from, sha) => {
    const k = appKey(to);
    if (sha != null && io.exists(to) && io.sha256(to) === sha) made[k] = { from, sha };
    else if (record[k]) made[k] = record[k];
  };
  for (const c of copies) {
    if (c.convert) keep(c.to, c.recipe, c.want);
    if (c.thumb) keep(c.thumbTo, c.thumbRecipe, c.thumbWant);
  }

  // a thumbnail nothing loads (model taken out of the list, renamed view, a view that is not a colour's first photo)
  // is reported, never removed by the tool; the other brands' thumbnails are the ones their generated files load
  // (SUCCESS-1: Moloka and Success share img/products/thumbs/)
  const wantedThumbs = new Set(withThumb.map((c) => path.basename(c.thumbTo)));
  for (const other of allConfigs()) {
    if (other.out === config.out) continue;
    const file = path.join(ROOT, other.out);
    if (!fs.existsSync(file)) continue;
    for (const m of fs.readFileSync(file, 'utf8').matchAll(/"img\/products\/thumbs\/([^"]+)"/g)) {
      if (withThumb.some((c) => path.basename(c.thumbTo) === m[1])) problems.push('thumbnail of two brands: ' + m[1]);
      wantedThumbs.add(m[1]);
    }
  }
  for (const f of io.readdir(OUT_THUMB)) {
    if (!wantedThumbs.has(f)) problems.push('thumbnail nothing loads: ' + path.relative(ROOT, path.join(OUT_THUMB, f)));
  }
  return { problems, copied, thumbs, converted, withThumb, made };
}

if (require.main === module) {
  try {
    main();
  } catch (e) {
    if (!(e instanceof ImportError)) throw e;
    console.error('import-brand: ' + e.message);
    process.exitCode = 1;
  }
} else {
  module.exports = { withTempFolder, ImportError, fail, loadConfig, build, checkClashes, otherBrands, placeAll, madeJson, readMade, madeFileOf, scriptId, OUT_IMG, OUT_THUMB, THUMB };
}
