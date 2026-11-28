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
