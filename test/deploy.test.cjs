// tools/deploy.cjs: settings, upload order and the FTP / curl strings (no network). Run: node --test test/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { spawn, spawnSync } = require('node:child_process');
const d = require('../tools/deploy.cjs');

const TEMPLATE = [
  '# comment',
  'FTP_HOST=wpisz-tu-serwer-ftp',
  'FTP_USER=wpisz-tu-login-ftp',
  'FTP_PASS=wpisz-tu-haslo-ftp',
  '',
  'APP_USER=wpisz-tu-login-do-apki',
  'APP_PASS=wpisz-tu-haslo-do-apki',
].join('\r\n');

test('parseEnv reads KEY=value lines (CRLF from Notepad), keeps "=" and "#" inside values', () => {
  const env = d.parseEnv('# x\r\nFTP_PASS=a=b#c \r\n\r\nFTP_HOST = s64.cyber-folks.pl\n');
  assert.deepEqual(env, { FTP_PASS: 'a=b#c', FTP_HOST: 's64.cyber-folks.pl' });
  assert.throws(() => d.parseEnv('just text'), /KEY=value/);
});

test('the unfilled template is refused with the list of missing FTP values', () => {
  assert.throws(() => d.settings(d.parseEnv(TEMPLATE)), /fill in FTP_HOST, FTP_USER, FTP_PASS/);
});

test('settings fill defaults: app.i-ber.de over https, FTP login folder, no app login from placeholders', () => {
  const cfg = d.settings(d.parseEnv(TEMPLATE.replace(/wpisz-tu-(serwer|login|haslo)-ftp/g, (m, k) => ({ serwer: 's64.cyber-folks.pl', login: 'app@i-ber.de', haslo: 'p"w\\d' })[k])));
  assert.equal(cfg.url, 'https://app.i-ber.de/');
  assert.equal(cfg.dir, '/');
  assert.equal(cfg.appUser, '');
  assert.equal(cfg.pass, 'p"w\\d');
  assert.throws(() => d.settings({ FTP_HOST: 'ftp://x', FTP_USER: 'u', FTP_PASS: 'p' }), /host name only/);
  assert.throws(() => d.settings({ FTP_HOST: 'x', FTP_USER: 'u', FTP_PASS: 'p', APP_URL: 'http://x/' }), /https/);
  assert.equal(d.settings({ FTP_HOST: 'x', FTP_USER: 'u', FTP_PASS: 'p', FTP_DIR: 'public_html\\app' }).dir, '/public_html/app/');
});

test('upload order puts sw.js and then index.html last', () => {
  const order = d.uploadOrder(['index.html', 'sw.js', 'js/app.js', 'css/app.css', 'img/a.svg']);
  assert.deepEqual(order, ['css/app.css', 'img/a.svg', 'js/app.js', 'sw.js', 'index.html']);
});

test('FTP URL is relative to the login folder and encodes odd characters', () => {
  const cfg = { host: 's64.cyber-folks.pl', dir: '/' };
  assert.equal(d.ftpUrl(cfg, 'img/icons/icon-192.png'), 'ftp://s64.cyber-folks.pl/img/icons/icon-192.png');
  assert.equal(d.ftpUrl({ host: 'h', dir: '/sub dir/' }, 'a#b.js'), 'ftp://h/sub%20dir/a%23b.js');
});

test('curl gets the login as a quoted config line (stdin), with quotes and backslashes escaped', () => {
  assert.equal(d.curlUserConfig('app@i-ber.de', 'p"w\\d'), 'user = "app@i-ber.de:p\\"w\\\\d"\n');
});

test('curl reads that config line back to the exact login (real curl against a local server)', async (t) => {
  if (spawnSync('curl', ['--version']).status !== 0) return t.skip('curl not installed');
  const pass = 'p"w\\d:x y';
  let seen = null;
  const server = http.createServer((req, res) => { seen = req.headers.authorization || ''; res.end('ok'); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const url = 'http://127.0.0.1:' + server.address().port + '/';
    const code = await new Promise((resolve) => {
      const p = spawn('curl', ['--silent', '--max-time', '5', '-K', '-', url]);
      p.on('close', resolve);
      p.stdin.end(d.curlUserConfig('app@i-ber.de', pass));
    });
    assert.equal(code, 0);
    assert.equal(Buffer.from(seen.replace(/^Basic /, ''), 'base64').toString('utf8'), 'app@i-ber.de:' + pass);
  } finally {
    server.close();
  }
});

// D9: checks before an upload / zip
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const OK = {
  url: 'https://app.i-ber.de/', anonStatus: 401, appLogin: true, unreadable: [], branch: 'main',
  head: 'a'.repeat(40), pushed: 'a'.repeat(40), changed: ['js/app.js'], localName: 'iber-shell-v9', liveName: 'iber-shell-v8',
};

test('cacheName reads iber-shell-v<N> from sw.js, empty when missing', () => {
  assert.equal(d.cacheName("var CACHE_NAME = 'iber-shell-v12';"), 'iber-shell-v12');
  assert.equal(d.cacheName('<html>login</html>'), '');
  assert.equal(d.cacheName(fs.readFileSync(path.resolve(__dirname, '../app/sw.js'), 'utf8')).startsWith('iber-shell-v'), true);
});

test('refusals: nothing when the password is on, HEAD is pushed and the version is bumped', () => {
  assert.deepEqual(d.refusals(OK), []);
  assert.deepEqual(d.refusals({ ...OK, changed: [], liveName: 'iber-shell-v9' }), [], 'nothing changed is not a refusal');
  assert.deepEqual(d.refusals({ ...OK, liveName: '' }), [], 'first deploy: no live sw.js');
});

test('refusals (a): password protection off', () => {
  assert.match(d.refusals({ ...OK, anonStatus: 200 }).join('\n'), /answers 200, expected 401 - password protection is off/);
});

test('refusals (b): HEAD not pushed, or the branch not on origin', () => {
  assert.match(d.refusals({ ...OK, pushed: 'b'.repeat(40) }).join('\n'), /HEAD aaaaaaa is not origin\/main bbbbbbb - push/);
  assert.match(d.refusals({ ...OK, pushed: '' }).join('\n'), /origin\/main does not exist - push first/);
});

test('refusals (c): files changed but CACHE_NAME equals the live one', () => {
  const r = d.refusals({ ...OK, liveName: 'iber-shell-v9', changed: ['js/app.js', 'css/app.css'] });
  assert.deepEqual(r, ['2 file(s) differ from the live site, but CACHE_NAME is still iber-shell-v9 - bump it and ?v=9 in index.html']);
  assert.match(d.refusals({ ...OK, localName: '' }).join('\n'), /no CACHE_NAME in app\/sw.js/);
});

test('refusals: no app login, or live files that cannot be read (wrong APP_PASS)', () => {
  assert.match(d.refusals({ ...OK, appLogin: false }).join('\n'), /APP_USER \/ APP_PASS not set/);
  assert.match(d.refusals({ ...OK, unreadable: ['sw.js: HTTP 401'] }).join('\n'), /live sw.js: HTTP 401 - cannot compare/);
});

test('fetchLive + changedFiles against a local server: 401 without login, missing and different files', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-test-'));
  fs.writeFileSync(path.join(dir, 'same.js'), 'same');
  fs.writeFileSync(path.join(dir, 'new.js'), 'new');
  fs.writeFileSync(path.join(dir, 'diff.js'), 'local');
  const live = { '/same.js': 'same', '/diff.js': 'old' };
  const auth = 'Basic ' + Buffer.from('u:p').toString('base64');
  const server = http.createServer((req, res) => {
    if (req.headers.authorization !== auth) { res.statusCode = 401; return res.end('login'); }
    if (!(req.url in live)) { res.statusCode = 404; return res.end(); }
    res.end(live[req.url]);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const cfg = { url: 'http://127.0.0.1:' + server.address().port + '/', appUser: 'u', appPass: 'p' };
    const got = await d.fetchLive(cfg, ['same.js', 'new.js', 'diff.js']);
    assert.equal(got.anonStatus, 401);
    assert.deepEqual(got.entries.map((e) => e.rel + ' ' + e.status), ['same.js 200', 'new.js 404', 'diff.js 200']);
    assert.deepEqual(d.changedFiles(got.entries, dir), ['new.js', 'diff.js']);
    const wrong = await d.fetchLive({ ...cfg, appPass: 'x' }, ['same.js']);
    assert.deepEqual(wrong.entries.map((e) => e.status), [401]);
    assert.deepEqual((await d.fetchLive({ ...cfg, appUser: '' }, ['same.js'])).entries, [], 'no login: files not fetched');
  } finally {
    server.close();
    for (const f of ['same.js', 'new.js', 'diff.js']) fs.unlinkSync(path.join(dir, f));
    fs.rmdirSync(dir);
  }
});

test('writeZip writes HEAD:app as a zip and refuses an existing file, a non-.zip name or a path in app/', () => {
  const out = path.join(os.tmpdir(), 'deploy-test-' + process.pid + '-' + Date.now() + '.zip');
  try {
    assert.equal(d.writeZip(out), out);
    assert.equal(fs.readFileSync(out).toString('latin1', 0, 2), 'PK');
    assert.throws(() => d.writeZip(out), /already exists/);
  } finally {
    if (fs.existsSync(out)) fs.unlinkSync(out);
  }
  assert.throws(() => d.writeZip(path.join(os.tmpdir(), 'x.tar')), /must end with \.zip/);
  assert.throws(() => d.writeZip(path.resolve(__dirname, '../app/x.zip')), /not inside app/);
});
