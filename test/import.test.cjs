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
