// D20b, D38b: the import's temporary folder (mkdtemp) goes away also when the work fails - only the files the tool named,
// by name, then rmdirSync; never a recursive remove (agents/kit/protokol/kasowanie.md).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { withTempFolder, ImportError } = require('../tools/import-brand.cjs');

const PREFIX = 'import-brand-test-';

test('withTempFolder: returns what the work returns, the folder is gone afterwards', () => {
  let seen;
  const r = withTempFolder(PREFIX, (inTmp) => {
    seen = path.dirname(inTmp('a.txt'));
    fs.writeFileSync(inTmp('a.txt'), 'a');
    fs.writeFileSync(inTmp('b.jpg'), 'b');
    inTmp('never-written.jpg');
    return 42;
  });
  assert.equal(r, 42);
  assert.equal(path.basename(seen).startsWith(PREFIX), true);
  assert.equal(fs.existsSync(seen), false);
});

test('withTempFolder (D20b): the work fails (script failed) - error passed on, named files and the folder removed', () => {
  let seen;
  assert.throws(() => withTempFolder(PREFIX, (inTmp) => {
    seen = path.dirname(inTmp('png.txt'));
    fs.writeFileSync(inTmp('png.txt'), 'list');
    fs.writeFileSync(inTmp('0.jpg'), 'half');
    throw new ImportError('resize-jpg.ps1 failed: 1');
  }), (e) => e instanceof ImportError && e.message === 'resize-jpg.ps1 failed: 1');
  assert.equal(fs.existsSync(seen), false);
});

test('withTempFolder (D20b): any other exception cleans up the same way', () => {
  let seen;
  assert.throws(() => withTempFolder(PREFIX, (inTmp) => {
    seen = path.dirname(inTmp('thumbs.txt'));
    fs.writeFileSync(inTmp('thumbs.txt'), 'list');
    fs.readFileSync(inTmp('0-thumb.jpg'));
  }), { code: 'ENOENT' });
  assert.equal(fs.existsSync(seen), false);
});

test('withTempFolder (D20b): a file nobody named is never removed - the folder stays, a warning, no error', () => {
  let seen;
  const warnings = [];
  const error = console.error;
  console.error = (msg) => warnings.push(msg);
  try {
    withTempFolder(PREFIX, (inTmp) => {
      seen = path.dirname(inTmp('a.txt'));
      fs.writeFileSync(inTmp('a.txt'), 'a');
      fs.writeFileSync(path.join(seen, 'stranger.txt'), 's');
    });
  } finally {
    console.error = error;
  }
  try {
    assert.equal(fs.existsSync(path.join(seen, 'a.txt')), false);
    assert.equal(fs.readFileSync(path.join(seen, 'stranger.txt'), 'utf8'), 's');
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /^import-brand: warning - temporary folder left in place \(ENOTEMPTY\): /);
  } finally {
    // this test's own leftovers, by name
    fs.unlinkSync(path.join(seen, 'stranger.txt'));
    fs.rmdirSync(seen);
  }
});

// D38b: fail() used to call process.exit, so a failure deep inside the work (placeAll -> allConfigs -> loadConfig of a bad
// tools/*-models.json) ended the process before withTempFolder's finally ran and the mkdtemp folder stayed behind.
const { fail, loadConfig } = require('../tools/import-brand.cjs');

test('fail (D38b): throws an ImportError with the message, the process goes on', () => {
  assert.throws(() => fail('MM2629: not in index.csv'), (e) => e instanceof ImportError && e.message === 'MM2629: not in index.csv');
});

test('withTempFolder (D38b): a bad models file read inside the work - ImportError passed on, named files and the folder removed', () => {
  let seen;
  assert.throws(() => withTempFolder(PREFIX, (inTmp) => {
    seen = path.dirname(inTmp('png.txt'));
    fs.writeFileSync(inTmp('png.txt'), 'list');
    const bad = inTmp('broken-models.json');
    fs.writeFileSync(bad, JSON.stringify({ site: 'nowhere', models: [] }));
    loadConfig(bad);
  }), (e) => e instanceof ImportError && e.message === 'broken-models.json: unknown site "nowhere"');
  assert.equal(fs.existsSync(seen), false);
});

test('command line (D38b): a failure is one line "import-brand: ..." on stderr and exit code 1', () => {
  const r = require('node:child_process').spawnSync(process.execPath, [path.join(__dirname, '..', 'tools', 'import-brand.cjs')], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr, 'import-brand: usage: node tools/import-brand.cjs <photo-folder> <catalog.json> [--models tools/<brand>-models.json] [--check]\n');
});

// D20a: --check compares the app's converted photos and thumbnails with tools/<brand>-made.json and converts nothing (GDI+ may
// encode other JPEG bytes on another station); the import converts only what the app does not have with the recorded sha.
// placeAll runs with app files in memory and a fake script whose output bytes depend on the "station".
const crypto = require('node:crypto');
const { placeAll, madeJson, readMade, scriptId, OUT_IMG, OUT_THUMB, THUMB } = require('../tools/import-brand.cjs');
const hash = (b) => crypto.createHash('sha256').update(b).digest('hex');
const SRC = path.join(__dirname, 'no-such-download');

function fakeWorld(station) {
  const disk = new Map();
  const calls = [];
  const io = {
    ps(script, list) {
      const lines = fs.readFileSync(list, 'utf8').split('\n').filter(Boolean);
      calls.push({ script, lines });
      for (const line of lines) {
        const [from, to] = line.split('|');
        const input = disk.has(from) ? disk.get(from) : fs.readFileSync(from);
        fs.writeFileSync(to, Buffer.concat([Buffer.from(script + '@' + station + ':'), input]));
      }
    },
    sha256: (f) => hash(disk.has(f) ? disk.get(f) : fs.readFileSync(f)),
    exists: (f) => disk.has(f) || [...disk.keys()].some((k) => path.dirname(k) === f),
    copy(from, to) {
      assert.equal(disk.has(to), false, 'copy over ' + to);
      disk.set(to, disk.has(from) ? disk.get(from) : fs.readFileSync(from));
    },
    mkdir() {},
    readdir: (dir) => [...disk.keys()].filter((k) => path.dirname(k) === dir).map((k) => path.basename(k))
  };
  return { disk, calls, io };
}

// one PNG model colour (front with a thumbnail + links) and one JPEG colour (front with a thumbnail)
function copiesOf(disk) {
  const src = (name, text) => {
    const f = path.join(SRC, name);
    disk.set(f, Buffer.from(text));
    return { from: f, sha: hash(text) };
  };
  return [
    { ...src('ZZ1 C1 front.png', 'png front'), to: path.join(OUT_IMG, 'zz-test1-c1-front.jpg'), convert: true, canvas: { w: 40, h: 30 }, thumb: true },
    { ...src('ZZ1 C1 links.png', 'png links'), to: path.join(OUT_IMG, 'zz-test1-c1-links.jpg'), convert: true, canvas: null, thumb: false },
    { ...src('ZZ2 C1 front.jpg', 'jpg front'), to: path.join(OUT_IMG, 'zz-test2-c1-front.jpg'), convert: false, canvas: null, thumb: true }
  ];
}

const CONFIG = { out: 'app/js/zztest.js' };
const run = (world, check, record) => withTempFolder(PREFIX, (inTmp) => placeAll(copiesOf(world.disk), CONFIG, check, inTmp, record, world.io));
const appFiles = (disk) => [...disk.keys()].filter((k) => k.startsWith(OUT_IMG)).map((k) => path.relative(OUT_IMG, k).replace(/\\/g, '/')).sort();

test('placeAll (D20a): the first import converts and copies everything, the record names every made file with its sha', () => {
  const w = fakeWorld('A');
  const r = run(w, false, {});
  assert.deepEqual(r.problems, []);
  assert.equal(r.converted, 4);
  assert.deepEqual(w.calls.map((c) => [c.script, c.lines.length]), [['png-to-jpg.ps1', 2], ['resize-jpg.ps1', 2]]);
  assert.match(w.calls[0].lines[0], /\|40\|30$/);
  assert.deepEqual([r.copied, r.thumbs], [3, 2]);
  assert.deepEqual(appFiles(w.disk), ['thumbs/zz-test1-c1-front.jpg', 'thumbs/zz-test2-c1-front.jpg',
    'zz-test1-c1-front.jpg', 'zz-test1-c1-links.jpg', 'zz-test2-c1-front.jpg']);
  assert.deepEqual(Object.keys(r.made).sort(), ['img/products/thumbs/zz-test1-c1-front.jpg', 'img/products/thumbs/zz-test2-c1-front.jpg',
    'img/products/zz-test1-c1-front.jpg', 'img/products/zz-test1-c1-links.jpg']);
  const front = path.join(OUT_IMG, 'zz-test1-c1-front.jpg');
  assert.deepEqual(r.made['img/products/zz-test1-c1-front.jpg'], {
    from: scriptId('png-to-jpg.ps1') + ' ' + hash('png front') + ' canvas 40x30', sha: hash(w.disk.get(front)) });
  // the thumbnail of a PNG is made from the converted photo: its sha is in "from"
  assert.equal(r.made['img/products/thumbs/zz-test1-c1-front.jpg'].from, scriptId('resize-jpg.ps1') + ' ' + hash(w.disk.get(front)) + ' long ' + THUMB);
  assert.equal(w.disk.get(path.join(OUT_THUMB, 'zz-test1-c1-front.jpg')).toString(), 'resize-jpg.ps1@A:png-to-jpg.ps1@A:png front');
  assert.equal(r.made['img/products/thumbs/zz-test2-c1-front.jpg'].from, scriptId('resize-jpg.ps1') + ' ' + hash('jpg front') + ' long ' + THUMB);
  // the record survives its own JSON
  assert.deepEqual(readMade(madeJson(r.made), 'x'), r.made);
});

test('placeAll (D20a): --check on another station converts nothing and is up to date (other JPEG bytes there do not matter)', () => {
  const a = fakeWorld('A');
  const first = run(a, false, {});
  const b = fakeWorld('B');
  for (const [k, v] of a.disk) b.disk.set(k, v);
  const r = run(b, true, first.made);
  assert.deepEqual(r.problems, []);
  assert.deepEqual(b.calls, []);
  assert.equal(r.converted, 0);
  assert.equal(madeJson(r.made), madeJson(first.made));
  // the import there too: nothing converted, nothing copied, the record unchanged
  const again = run(b, false, first.made);
  assert.deepEqual(again.problems, []);
  assert.deepEqual(b.calls, []);
  assert.deepEqual([again.copied, again.thumbs], [0, 0]);
  assert.equal(madeJson(again.made), madeJson(first.made));
});

test('placeAll (D20a): --check without a record entry is a problem for every made file and still converts nothing', () => {
  const a = fakeWorld('A');
  run(a, false, {});
  a.calls.length = 0;
  const r = run(a, true, {});
  assert.deepEqual(a.calls, []);
  assert.deepEqual(r.problems, [
    'no recorded conversion for ' + path.join('app', 'img', 'products', 'zz-test1-c1-front.jpg') + ' (the import without --check makes it)',
    'no recorded conversion for ' + path.join('app', 'img', 'products', 'zz-test1-c1-links.jpg') + ' (the import without --check makes it)',
    'no recorded thumbnail for ' + path.join('app', 'img', 'products', 'thumbs', 'zz-test2-c1-front.jpg') + ' (the import without --check makes it)'
  ]);
  assert.deepEqual(r.made, {});
});

test('placeAll (D20a): a hand-edited photo or thumbnail is still found by --check (the app file has not the recorded sha)', () => {
  const a = fakeWorld('A');
  const first = run(a, false, {});
  a.disk.set(path.join(OUT_IMG, 'zz-test1-c1-links.jpg'), Buffer.from('edited'));
  a.disk.set(path.join(OUT_THUMB, 'zz-test2-c1-front.jpg'), Buffer.from('edited'));
  a.disk.delete(path.join(OUT_THUMB, 'zz-test1-c1-front.jpg'));
  a.calls.length = 0;
  const r = run(a, true, first.made);
  assert.deepEqual(a.calls, []);
  assert.deepEqual(r.problems, [
    'missing thumbnail: ' + path.join('app', 'img', 'products', 'thumbs', 'zz-test1-c1-front.jpg'),
    'different photo already in the app: ' + path.join('app', 'img', 'products', 'zz-test1-c1-links.jpg'),
    'different thumbnail already in the app: ' + path.join('app', 'img', 'products', 'thumbs', 'zz-test2-c1-front.jpg')
  ]);
  // the old entries stay: the record is not what hides the problem
  assert.equal(madeJson(r.made), madeJson(first.made));
});

test('placeAll (D20a): the import converts only what is missing or out of date, never overwrites a different app file', () => {
  const a = fakeWorld('A');
  const first = run(a, false, {});
  const b = fakeWorld('B');
  for (const [k, v] of a.disk) b.disk.set(k, v);
  b.disk.delete(path.join(OUT_THUMB, 'zz-test2-c1-front.jpg'));
  b.disk.set(path.join(OUT_IMG, 'zz-test1-c1-links.jpg'), Buffer.from('edited'));
  const r = run(b, false, first.made);
  assert.deepEqual(b.calls.map((c) => [c.script, c.lines.length]), [['png-to-jpg.ps1', 1], ['resize-jpg.ps1', 1]]);
  assert.match(b.calls[0].lines[0], /ZZ1 C1 links\.png\|/);
  assert.match(b.calls[1].lines[0], /ZZ2 C1 front\.jpg\|/);
  assert.deepEqual(r.problems, ['different photo already in the app: ' + path.join('app', 'img', 'products', 'zz-test1-c1-links.jpg')]);
  assert.equal(b.disk.get(path.join(OUT_IMG, 'zz-test1-c1-links.jpg')).toString(), 'edited');
  assert.equal(r.thumbs, 1);
  // the missing thumbnail made on station B gets B's sha; the photo with a problem keeps its old entry
  const t = 'img/products/thumbs/zz-test2-c1-front.jpg';
  assert.equal(r.made[t].sha, hash(Buffer.from('resize-jpg.ps1@B:jpg front')));
  assert.deepEqual(r.made['img/products/zz-test1-c1-links.jpg'], first.made['img/products/zz-test1-c1-links.jpg']);
});

test('placeAll (D20a): another "from" (changed script, other canvas) = out of date: --check reports it, the import makes it again', () => {
  const a = fakeWorld('A');
  const first = run(a, false, {});
  const old = JSON.parse(JSON.stringify(first.made));
  old['img/products/zz-test1-c1-front.jpg'].from = 'png-to-jpg.ps1@000000000000 ' + hash('png front') + ' canvas 40x30';
  a.calls.length = 0;
  const r = run(a, true, old);
  assert.deepEqual(a.calls, []);
  assert.deepEqual(r.problems, ['no recorded conversion for ' + path.join('app', 'img', 'products', 'zz-test1-c1-front.jpg') + ' (the import without --check makes it)']);
  const again = run(a, false, old);
  assert.deepEqual(again.problems, []);
  assert.deepEqual(a.calls.map((c) => [c.script, c.lines.length]), [['png-to-jpg.ps1', 1]]);
  assert.equal(madeJson(again.made), madeJson(first.made));
});

test('placeAll (D20a): an entry of a file the models file no longer has is dropped from the new record', () => {
  const a = fakeWorld('A');
  const first = run(a, false, {});
  const old = { ...first.made, 'img/products/zz-gone-c1-front.jpg': { from: 'x', sha: hash('x') } };
  const r = run(a, true, old);
  assert.deepEqual(r.problems, []);
  assert.equal(madeJson(r.made), madeJson(first.made));
  assert.notEqual(madeJson(r.made), madeJson(old));
});

test('readMade (D20a): a broken record stops the import with its name', () => {
  assert.throws(() => readMade('{', 'tools/x-made.json'), (e) => e instanceof ImportError && /^tools\/x-made\.json: not JSON/.test(e.message));
  assert.throws(() => readMade('{"files":[]}', 'tools/x-made.json'), { message: 'tools/x-made.json: no "files" object' });
  assert.throws(() => readMade('{"files":{"a.jpg":{"from":"f","sha":"12"}}}', 'tools/x-made.json'), { message: 'tools/x-made.json: bad entry a.jpg' });
});

// MOLOKA-11: "gone" = a model the maker took off its site (only in the old index.csv): after every model that is on the site, with the
// colours that are gone in "unavailable"; "aspect" = the aspect of the front photo when the views of a model differ (MQ6673A)
const { build } = require('../tools/import-brand.cjs');

function fakeDownload() {
  // a folder with index.csv, catalog.json and JPEGs that only have a size (build reads the SOF marker, never decodes)
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'import-gone-'));
  const jpeg = (w, h) => {
    const b = Buffer.alloc(32);
    b.set([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08], 0);
    b.writeUInt16BE(h, 7);
    b.writeUInt16BE(w, 9);
    return b;
  };
  const rows = [['AAA', 'C1', 'front', 1000, 1000], ['BBB', 'C1', 'front', 1000, 1000], ['OLD', 'C1', 'front', 1000, 400], ['OLD', 'C1', 'links', 1000, 440],
    ['GONE', 'C1', 'front', 1000, 1000]];
  const csv = ['marka;linia;model;kolor;widok;plik;strona;zdjecie_url;sha256;uwaga'];
  const pages = [];
  for (const [model, colour, view, w, h] of rows) {
    const file = model + '-' + colour + '-' + view + '.jpg';
    fs.writeFileSync(path.join(dir, file), jpeg(w, h));
    const url = 'https://site/' + model.toLowerCase() + '-' + colour.toLowerCase();
    csv.push(['MOLOKA', '', model, colour, view, file, url, '', 'x', ''].join(';'));
    if (!pages.some((p) => p.url === url)) pages.push({ url, text: '50-20-140', material: 'metal', type: 'damskie', offer: '' });
  }
  fs.writeFileSync(path.join(dir, 'index.csv'), csv.join('\n') + '\n');
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify(pages));
  return dir;
}

function buildWith(models) {
  const dir = fakeDownload();
  try {
    const config = { file: 'tools/test-models.json', site: 'moloka', collection: 'moloka', demoPrice: 59.9, lines: [], models };
    return build(dir, path.join(dir, 'catalog.json'), config);
  } finally {
    for (const f of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir, f));
    fs.rmdirSync(dir);
  }
}

const gone = (extra) => ({ model: 'GONE', gone: true, unavailable: ['C1'], ...extra });
const productsOf = (r) => JSON.parse(/var api = ([\s\S]*?);\n  if \(typeof module/.exec(r.js)[1]).products;

test('build (MOLOKA-11): a "gone" model comes after the models of the site, its colours are out, the others in stock', () => {
  const products = productsOf(buildWith([{ model: 'AAA' }, { model: 'BBB' }, gone()]));
  assert.deepEqual(products.map((p) => p.name), ['MOLOKA AAA', 'MOLOKA BBB', 'MOLOKA GONE']);
  assert.deepEqual(products.map((p) => p.colors[0].stock), ['in', 'in', 'out']);
  // a gone model between two models of the site is refused, so is any other order
  assert.throws(() => buildWith([{ model: 'AAA' }, gone(), { model: 'BBB' }]), /not in site order [(]index[.]csv; "gone" models last[)], expected: AAA, BBB, GONE/);
  assert.throws(() => buildWith([{ model: 'BBB' }, { model: 'AAA' }, gone()]), /not in site order/);
});

test('build (MOLOKA-11): "gone" must be true and needs "unavailable" colours (a model with nothing gone is on the site)', () => {
  assert.throws(() => buildWith([{ model: 'AAA' }, { model: 'GONE', gone: true }]), /GONE: "gone" needs "unavailable" colours/);
  assert.throws(() => buildWith([{ model: 'AAA' }, { model: 'GONE', gone: true, unavailable: [] }]), /GONE: "gone" needs "unavailable" colours/);
  assert.throws(() => buildWith([{ model: 'AAA' }, gone({ gone: 'yes' })]), /GONE: "gone" must be true/);
  assert.throws(() => buildWith([{ model: 'AAA' }, gone({ unavailable: ['C2'] })]), /"unavailable" colour C2 has no photos/);
});

test('build (MOLOKA-11): photos of different aspect need "aspect" (one of them); when they agree "aspect" is refused', () => {
  assert.throws(() => buildWith([{ model: 'OLD', frame: 0.9 }]), /OLD: photo aspect differs between colours: 2.5 \| 2.27/);
  const fit = (extra) => productsOf(buildWith([{ model: 'OLD', frame: 0.9, ...extra }]))[0].photoFit;
  assert.deepEqual(fit({ aspect: 2.5 }), { frame: 0.9, aspect: 2.5 });
  assert.throws(() => fit({ aspect: 2.4 }), /OLD: "aspect" 2.4 is the aspect of no photo \(2.5, 2.27\)/);
  assert.throws(() => buildWith([{ model: 'AAA', frame: 0.9, aspect: 1 }]), /AAA: "aspect" is set but the photos agree - remove it/);
});

// BERGMAN-SUN-1: bergman.pl's sunglasses = a second models file of the Bergman collection ("site": "bergman-sun")
function sunDownload(rows, page) {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'import-sun-'));
  const b = Buffer.alloc(32);
  b.set([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08], 0);
  b.writeUInt16BE(415, 7);
  b.writeUInt16BE(900, 9);
  const csv = ['marka;linia;model;kolor;widok;plik;strona;zdjecie_url;sha256;uwaga'];
  const pages = [];
  for (const [model, colour, view] of rows) {
    const file = model + '-' + colour + '-' + view.replace(' ', '-') + '.jpg';
    fs.writeFileSync(path.join(dir, file), b);
    const url = 'https://bergman.pl/model-podglad_pl.php?model__id=' + model + colour;
    csv.push(['BERGMAN', 'ORANGE', model, colour, view, file, url, '', 'x', ''].join(';'));
    if (!pages.some((p) => p.url === url)) {
      pages.push({ url, colour, text: '48-18-130', material: 'TPEE', gender: 'dziecięce', rim: 'ramka', isNew: true, clips: [], nightClip: false, ...page });
    }
  }
  fs.writeFileSync(path.join(dir, 'index.csv'), csv.join('\n') + '\n');
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify(pages));
  return dir;
}

function buildSun(rows, page, site = 'bergman-sun') {
  const dir = sunDownload(rows, page);
  try {
    const config = { file: 'tools/test-models.json', site, collection: 'bergman', demoPrice: 44.9,
      lines: [{ id: 'orange', name: 'Orange', source: 'ORANGE' }], models: [{ model: 'O124', frame: 0.94 }] };
    return productsOf(build(dir, path.join(dir, 'catalog.json'), config));
  } finally {
    for (const f of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir, f));
    fs.rmdirSync(dir);
  }
}

test('build (BERGMAN-SUN-1): a bergman.pl sunglasses model - sun, no clip, line in name and id, TPEE, the chain photos after their view', () => {
  const [p] = buildSun([['O124', 'C1', 'front'], ['O124', 'C1', 'links'], ['O124', 'C1', 'front kette'], ['O124', 'C1', 'links kette']]);
  assert.equal(p.id, 'orange-o124');
  assert.equal(p.name, 'ORANGE O124');
  assert.equal(p.line, 'orange');
  assert.equal(p.collection, 'bergman');
  assert.equal(p.sun, true);
  assert.equal(p.clipOn, false);
  assert.equal(p.isNew, true);
  assert.equal(p.material, 'Kunststoff - TPEE');
  assert.equal(p.gender, 'Kinder');
  assert.equal(p.nightClip, undefined);
  assert.deepEqual(p.colors[0].photos.map((ph) => ph.alt), ['ORANGE O124 C1 – Vorderansicht', 'ORANGE O124 C1 – Vorderansicht mit Kette',
    'ORANGE O124 C1 – Ansicht links', 'ORANGE O124 C1 – Ansicht links mit Kette']);
  assert.deepEqual(p.colors[0].photos.map((ph) => Boolean(ph.thumb)), [true, false, false, false]);
});

test('build (BERGMAN-SUN-1): a clip on the sunglasses list, an unknown word or a chain photo of another list stops the import', () => {
  assert.throws(() => buildSun([['O124', 'C1', 'front'], ['O124', 'C1', 'front clip']]), /O124: a "<view> clip" photo on the sunglasses list/);
  assert.throws(() => buildSun([['O124', 'C1', 'front']], { clips: ['O124-C1-1'] }), /O124 C1: a clip on the sunglasses listing/);
  assert.throws(() => buildSun([['O124', 'C1', 'front']], { nightClip: true }), /O124 C1: a clip on the sunglasses listing/);
  assert.throws(() => buildSun([['O124', 'C1', 'front']], { material: 'Bambus' }), /O124: unknown material "Bambus"/);
  // the clip-on list needs its "front clip" and never shows a chain
  assert.throws(() => buildSun([['O124', 'C1', 'front'], ['O124', 'C1', 'front kette']], { clips: ['x'] }, 'bergman'),
    /O124 C1: no "front clip" photo|O124: a "kette" photo, but only bergman.pl sunglasses are shown with a chain/);
  assert.throws(() => buildSun([['O124', 'C1', 'front'], ['O124', 'C1', 'front clip'], ['O124', 'C1', 'front kette']], { clips: ['x'] }, 'bergman'),
    /O124: a "kette" photo, but only bergman.pl sunglasses are shown with a chain/);
});

test('checkClashes (BERGMAN-SUN-1): a product id or photo file another generated file (or a demo model) has is refused, never shared', () => {
  const { checkClashes, otherBrands, loadConfig } = require('../tools/import-brand.cjs');
  const prod = (id, src) => ({ id, colors: [{ photos: [{ src: 'img/products/' + src }] }] });
  const others = [{ name: 'app/js/bergman.js', ids: new Set(['bergman-5978']), files: new Set(['5978-c3-front.jpg']) },
    { name: 'app/js/data.js', ids: new Set(['nc-501']), files: new Set() }];
  assert.doesNotThrow(() => checkClashes([prod('bergman-b100', 'b100-c1-front.jpg')], others));
  assert.throws(() => checkClashes([prod('bergman-5978', 'x.jpg')], others), { message: 'bergman-5978: product id already in app/js/bergman.js' });
  assert.throws(() => checkClashes([prod('nc-501', 'x.jpg')], others), { message: 'nc-501: product id already in app/js/data.js' });
  assert.throws(() => checkClashes([prod('bergman-b1', '5978-c3-front.jpg')], others),
    { message: 'bergman-b1: photo 5978-c3-front.jpg already in app/js/bergman.js' });
  // the real app: every brand against all the others (and data.js's demo models) - no clash today
  const tools = path.join(__dirname, '..', 'tools');
  const all = fs.readdirSync(tools).filter((f) => /-models\.json$/.test(f)).sort().map((f) => loadConfig(path.join(tools, f)));
  assert.ok(all.length >= 3);
  for (const config of all) {
    const os = otherBrands(config);
    assert.deepEqual(os.map((o) => o.name), all.filter((c) => c.out !== config.out).map((c) => c.out).sort().concat('app/js/data.js'));
    checkClashes(require(path.join(__dirname, '..', config.out)).products, os);
  }
});
