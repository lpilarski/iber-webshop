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

// DEPLOY-6: in a run with many URLs curl returns the code of the LAST transfer only (the backup rehearsal: 1 of 417 copies
// missing, exit 0); MANY_URLS makes a failure in the middle the exit code and retries a dropped transfer. Real curl, URLs
// and outputs through stdin as in curlRun (async here: the local server lives in this process).
test('MANY_URLS (DEPLOY-6, real curl): a dropped transfer is retried; one that keeps failing in the middle fails the run', { timeout: 60000 }, async (t) => {
  if (spawnSync('curl', ['--version']).status !== 0) return t.skip('curl not installed');
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  let flaky = 0;
  const server = http.createServer((req, res) => {
    if (req.url === '/flaky' && ++flaky === 1) return req.socket.destroy(); // the first attempt: connection dropped, no answer
    res.end('ok ' + req.url);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-test-many-'));
  const outs = [0, 1, 2].map((i) => path.join(tmp, i + '.txt'));
  const run = (args, urls) => new Promise((resolve) => {
    const p = spawn('curl', ['--silent', '--max-time', '5', ...args, '-K', '-']);
    p.on('close', resolve);
    p.stdin.end(urls.map((u, i) => d.configLine('url', u) + '\n' + d.configLine('output', outs[i]) + '\n').join(''));
  });
  try {
    const base = 'http://127.0.0.1:' + server.address().port;
    const dead = 'http://127.0.0.1:1/'; // nothing listens there: connection refused
    assert.equal(await run([], [base + '/a', dead, base + '/c']), 0, 'without MANY_URLS the failed middle transfer is hidden');
    assert.equal(fs.existsSync(outs[1]), false);
    fs.unlinkSync(outs[0]); fs.unlinkSync(outs[2]);
    assert.notEqual(await run(d.MANY_URLS, [base + '/a', dead, base + '/c']), 0, 'with MANY_URLS it is the exit code');
    if (fs.existsSync(outs[0])) fs.unlinkSync(outs[0]);
    assert.equal(await run(d.MANY_URLS, [base + '/a', base + '/flaky', base + '/c']), 0);
    assert.equal(flaky, 2, 'the dropped transfer was tried again');
    assert.deepEqual(outs.map((o) => fs.readFileSync(o, 'utf8')), ['ok /a', 'ok /flaky', 'ok /c']);
  } finally {
    server.close();
    for (const o of outs) if (fs.existsSync(o)) fs.unlinkSync(o);
    fs.rmdirSync(tmp);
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

test('refusals (c, D14a): a CACHE_NAME lower than the live one is refused, also with nothing changed; v10 > v9 by number', () => {
  const older = ['CACHE_NAME iber-shell-v9 is older than the live iber-shell-v10 - deploy only a newer version'];
  assert.deepEqual(d.refusals({ ...OK, localName: 'iber-shell-v9', liveName: 'iber-shell-v10' }), older);
  assert.deepEqual(d.refusals({ ...OK, localName: 'iber-shell-v9', liveName: 'iber-shell-v10', changed: [] }), older);
  assert.deepEqual(d.refusals({ ...OK, localName: 'iber-shell-v10', liveName: 'iber-shell-v9' }), [], 'compared as numbers, not as text');
});

test('refusals: no app login, or live files that cannot be read (wrong APP_PASS)', () => {
  assert.match(d.refusals({ ...OK, appLogin: false }).join('\n'), /APP_USER \/ APP_PASS not set/);
  assert.match(d.refusals({ ...OK, unreadable: ['sw.js: HTTP 401'] }).join('\n'), /live sw.js: HTTP 401 - cannot compare/);
});

test('fetchLive + changedFiles against a local server: 401 without login, missing and different files', async () => {
  // D23a: the committed side is a map of blob ids - none of these files exists on disk, so nothing is read from it
  const blobs = new Map(['same.js', 'new.js', 'diff.js'].map((f) => [f, d.gitBlobId(Buffer.from(f === 'diff.js' ? 'local' : f.replace('.js', '')))]));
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
    assert.deepEqual(d.changedFiles(got.entries, blobs), ['new.js', 'diff.js']);
    assert.deepEqual(d.changedFiles(got.entries, new Map()), ['same.js', 'new.js', 'diff.js'], 'a file without a blob counts as changed');
    const wrong = await d.fetchLive({ ...cfg, appPass: 'x' }, ['same.js']);
    assert.deepEqual(wrong.entries.map((e) => e.status), [401]);
    assert.deepEqual((await d.fetchLive({ ...cfg, appUser: '' }, ['same.js'])).entries, [], 'no login: files not fetched');
  } finally {
    server.close();
  }
});

test('headBlobs / gitBlobId / headText (D23a): the committed app/ of HEAD, ids as git computes them', () => {
  const git = (...a) => spawnSync('git', a, { cwd: path.resolve(__dirname, '..') });
  const head = git('rev-parse', 'HEAD').stdout.toString().trim();
  const blobs = d.headBlobs(head);
  const swId = git('rev-parse', head + ':app/sw.js').stdout.toString().trim();
  assert.equal(blobs.get('sw.js'), swId);
  assert.equal(blobs.get('index.html'), git('rev-parse', head + ':app/index.html').stdout.toString().trim());
  assert.equal(blobs.size, git('ls-tree', '-r', '--name-only', head, '--', 'app/').stdout.toString().trim().split('\n').length);
  assert.equal([...blobs.keys()].some((k) => k.startsWith('app/')), false, 'names are relative to app/');
  const swBytes = git('show', head + ':app/sw.js').stdout; // a Buffer: the blob byte for byte
  assert.equal(d.gitBlobId(swBytes), swId);
  assert.equal(d.cacheName(d.headText(head, 'sw.js')), d.cacheName(swBytes.toString('utf8')));
  assert.equal(d.gitBlobId(Buffer.from('')), 'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391', "git's id of the empty blob");
  assert.throws(() => d.headBlobs('no-such-rev-d23a'), /git ls-tree/);
});

test('fetchLive retries a network error (D34): thrown by fetch or while reading the body; HTTP statuses are not retried', async () => {
  const files = { 'a.js': 'A', 'b.js': 'B', 'gone.js': null, 'err.js': 500 };
  const calls = [];
  let failFetch = new Set(['a.js']); // fetch itself throws once (like "fetch failed")
  let failBody = new Set(['b.js']); // the body read throws once (like "terminated")
  const fake = async (url) => {
    const rel = url.replace('https://x.test/', '') || '/';
    calls.push(rel);
    if (failFetch.delete(rel)) throw new TypeError('fetch failed', { cause: new Error('ECONNRESET') });
    if (rel === '/') return { status: 401, arrayBuffer: async () => new ArrayBuffer(0) };
    const v = files[rel];
    const status = v === null ? 404 : typeof v === 'number' ? v : 200;
    return {
      status,
      arrayBuffer: async () => {
        if (failBody.delete(rel)) throw new TypeError('terminated');
        return Buffer.from(String(v));
      },
    };
  };
  const logged = [];
  const origError = console.error;
  console.error = (m) => logged.push(m);
  try {
    const net = { fetch: fake, tries: 3, pauseMs: 0, timeoutMs: 1000 };
    const cfg = { url: 'https://x.test/', appUser: 'u', appPass: 'p' };
    const got = await d.fetchLive(cfg, Object.keys(files), net);
    assert.equal(got.anonStatus, 401);
    assert.deepEqual(got.entries.map((e) => e.rel + ' ' + e.status + ' ' + (e.body ? e.body.toString() : '-')),
      ['a.js 200 A', 'b.js 200 B', 'gone.js 404 -', 'err.js 500 -']);
    assert.deepEqual(calls, ['/', 'a.js', 'a.js', 'b.js', 'b.js', 'gone.js', 'err.js'], 'one retry each for a.js and b.js, none for 404 / 500');
    assert.equal(logged.length, 2);
    assert.match(logged[0], /a\.js: fetch failed \(ECONNRESET\) - retry 1\/2/);
    assert.match(logged[1], /b\.js: terminated - retry 1\/2/);

    // a file that keeps failing: stops after net.tries attempts, the error names the file
    const calls2 = [];
    const always = async (url) => { calls2.push(url); if (url.endsWith('b.js')) throw new TypeError('terminated'); return fake(url); };
    await assert.rejects(d.fetchLive(cfg, ['a.js', 'b.js', 'gone.js'], { ...net, fetch: always }),
      /^Error: b\.js: network error after 3 attempt\(s\): terminated$/);
    assert.deepEqual(calls2.map((u) => u.replace('https://x.test/', '')), ['', 'a.js', 'b.js', 'b.js', 'b.js'], 'nothing fetched after the failing file');

    // the request without login is retried the same way
    failFetch = new Set(['/']);
    failBody = new Set();
    assert.equal((await d.fetchLive({ ...cfg, appUser: '' }, ['a.js'], net)).anonStatus, 401);
  } finally {
    console.error = origError;
  }
  assert.deepEqual([d.NET.tries, typeof d.NET.fetch], [3, 'function'], 'the real run: 3 attempts in all');
});

test('fetchLive: a hung connection times out and is retried (D35); an error that is not a network error is not', { timeout: 15000 }, async () => {
  // a real local server: the first request for each file hangs (no answer / body that never ends), the next one answers
  const hang = { '/head.js': 'head', '/body.js': 'body' };
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push(req.url);
    if (req.url === '/') { res.statusCode = 401; return res.end(); }
    const first = seen.filter((u) => u === req.url).length === 1;
    if (first && req.url === '/head.js') return; // never answers
    if (first && req.url === '/body.js') { res.writeHead(200, { 'content-length': 100 }); return res.write('part'); } // body hangs
    res.end(hang[req.url] || 'ok');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  // guard: code without a time limit would wait for the hung request forever (and keep this process alive);
  // after 5 s the server drops every connection, so such code ends in a plain test failure instead
  const guard = setTimeout(() => { server.closeAllConnections(); server.close(); }, 5000);
  const logged = [];
  const origError = console.error;
  console.error = (m) => logged.push(m);
  try {
    const net = { fetch: (...a) => fetch(...a), tries: 3, pauseMs: 0, timeoutMs: 300 };
    const cfg = { url: 'http://127.0.0.1:' + server.address().port + '/', appUser: 'u', appPass: 'p' };
    const got = await d.fetchLive(cfg, ['head.js', 'body.js', 'ok.js'], net);
    assert.deepEqual(got.entries.map((e) => e.rel + ' ' + e.status + ' ' + e.body.toString()), ['head.js 200 head', 'body.js 200 body', 'ok.js 200 ok']);
    assert.deepEqual(seen, ['/', '/head.js', '/head.js', '/body.js', '/body.js', '/ok.js']);
    assert.deepEqual(logged, ['deploy: head.js: no answer within 300 ms - retry 1/2', 'deploy: body.js: no answer within 300 ms - retry 1/2']);

    // a bad URL (not a network error): one attempt, the error names the request and is not called "network error"
    let calls = 0;
    const counting = { ...net, fetch: (...a) => { calls++; return fetch(...a); } };
    await assert.rejects(d.fetchLive({ ...cfg, url: 'not a url/' }, [], counting),
      /^Error: not a url\/ \(without login\): Failed to parse URL from not a url\/ \(Invalid URL\)$/);
    assert.equal(calls, 1, 'not retried');

    // any error while reading the body counts as a network error, whatever its type
    let bodyFails = 1;
    const odd = { ...net, fetch: async (url) => ({ status: 200, arrayBuffer: async () => {
      if (url.endsWith('x.js') && bodyFails-- > 0) throw new Error('socket hang up');
      return Buffer.from('x');
    } }) };
    logged.length = 0;
    assert.deepEqual((await d.fetchLive(cfg, ['x.js'], odd)).entries.map((e) => e.body.toString()), ['x']);
    assert.deepEqual(logged, ['deploy: x.js: socket hang up - retry 1/2']);
  } finally {
    clearTimeout(guard);
    console.error = origError;
    server.closeAllConnections();
    server.close();
  }
  assert.equal(d.NET.timeoutMs, 60000, 'the real run: 60 s per attempt');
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
  if (process.platform === 'win32') {
    // D14b: the same folder with other letter case (c:\ for C:\) is still app/
    const swapped = path.resolve(__dirname, '../app/x.zip').replace(/[a-z]/gi, (c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase()));
    try {
      assert.throws(() => d.writeZip(swapped), /not inside app/);
    } finally {
      if (fs.existsSync(swapped)) fs.unlinkSync(swapped); // a regression would have written it into app/
    }
  }
});

test('isInside (D14b): letter case ignored on win32 only; a sibling folder with the same prefix is outside', () => {
  assert.equal(d.isInside('c:\\work\\shop\\app\\x.zip', 'C:\\Work\\Shop\\App', 'win32'), true);
  assert.equal(d.isInside('C:\\Work\\Shop\\APP\\sub\\x.zip', 'C:\\Work\\Shop\\app', 'win32'), true);
  assert.equal(d.isInside('C:\\Work\\Shop\\app-old\\x.zip', 'C:\\Work\\Shop\\app', 'win32'), false);
  assert.equal(d.isInside('C:\\Work\\Shop\\x.zip', 'C:\\Work\\Shop\\app', 'win32'), false);
  assert.equal(d.isInside('/work/shop/app/x.zip', '/work/shop/app', 'linux'), true);
  assert.equal(d.isInside('/work/shop/APP/x.zip', '/work/shop/app', 'linux'), false, 'case matters on linux');
});

test('branchProblem (D14c): a detached HEAD is refused with its own message, also with --any-branch', () => {
  assert.equal(d.branchProblem('main', false), '');
  assert.equal(d.branchProblem('krok/X', true), '');
  assert.equal(d.branchProblem('krok/X', false), 'on branch krok/X: deploy only from main (or --any-branch)');
  for (const any of [false, true]) {
    assert.match(d.branchProblem('HEAD', any), /^detached HEAD \(no branch checked out\): switch to a branch first/);
  }
});

// D29 / DEPLOY-1: arguments are checked first; only an explicit --upload sends files to the live site
test('parseArgs: each mode flag alone, with the options', () => {
  const env = path.resolve('x.env');
  assert.equal(d.parseArgs(['--check-only']).mode, 'check-only');
  assert.equal(d.parseArgs(['--dry-run']).mode, 'dry-run');
  assert.equal(d.parseArgs(['--upload']).mode, 'upload');
  const none = { dryRun: false, backup: null, plan: null, savePlan: null }; // DEPLOY-6: the --delete-orphans options
  assert.deepEqual(d.parseArgs(['--zip', 'a.zip']), { help: false, mode: 'zip', zip: 'a.zip', env: path.resolve(__dirname, '../agents/deploy.env'), anyBranch: false, ...none });
  assert.deepEqual(d.parseArgs(['--zip-changed', 'b.zip']), { help: false, mode: 'zip-changed', zip: 'b.zip', env: path.resolve(__dirname, '../agents/deploy.env'), anyBranch: false, ...none });
  assert.deepEqual(d.parseArgs(['--any-branch', '--upload', '--env', 'x.env']), { help: false, mode: 'upload', zip: null, env, anyBranch: true, ...none });
  assert.equal(d.parseArgs(['--help']).help, true);
  assert.equal(d.parseArgs(['-h']).help, true);
});

test('parseArgs refuses no mode, two modes, unknown, repeated and value-less arguments', () => {
  const bad = [
    [[], /no mode given/],
    [['--any-branch'], /no mode given/],
    [['--env', 'x.env'], /no mode given/],
    [['--check-onyl'], /unknown argument: --check-onyl/],
    [['--uplaod'], /unknown argument: --uplaod/],
    [['upload'], /unknown argument: upload/],
    [['--check-only', 'extra'], /unknown argument: extra/],
    [['--check-only', '--check-only'], /--check-only given twice/],
    [['--dry-run', '--upload'], /only one mode: --dry-run and --upload/],
    [['--zip', 'a.zip', '--upload'], /only one mode: --zip and --upload/],
    [['--zip'], /--zip needs a file name/],
    [['--zip-changed'], /--zip-changed needs a file name/],
    [['--zip', 'a.zip', '--zip-changed', 'b.zip'], /only one mode: --zip and --zip-changed/],
    [['--zip-changed', 'b.zip', '--check-only'], /only one mode: --zip-changed and --check-only/],
    [['--zip', '--upload'], /--zip needs a file name/],
    [['--upload', '--env'], /--env needs a file name/],
  ];
  for (const [argv, re] of bad) assert.throws(() => d.parseArgs(argv), re, argv.join(' ') || '(none)');
});

test('main: a bad argument or --help returns 2 before the settings file is read; a good one goes on to read it', async () => {
  const missing = path.join(os.tmpdir(), 'deploy-test-missing-' + process.pid + '.env');
  const err = console.error;
  const said = [];
  console.error = (s) => said.push(String(s));
  try {
    // ['--upload', '--check-onyl']: a typo next to a real mode must stop too (the settings file is missing, so no network)
    for (const argv of [['--help'], ['--check-onyl'], [], ['--dry-run', '--upload'], ['--upload', '-h'], ['--upload', '--check-onyl']]) {
      said.length = 0;
      assert.equal(await d.main([...argv, '--env', missing]), 2, argv.join(' '));
      assert.match(said.join('\n'), /^(deploy: .*\n)?Usage: node tools\/deploy\.cjs <mode>/, argv.join(' '));
    }
  } finally {
    console.error = err;
  }
  // control: a valid mode reaches the settings file (= the step before git and the network)
  await assert.rejects(d.main(['--check-only', '--env', missing]), /missing .*deploy-test-missing-/);
});

test('the command line: "--help" (the D29 incident), a typo and no flag print the usage, exit 2, start nothing', () => {
  const cli = path.resolve(__dirname, '../tools/deploy.cjs');
  // D30: a settings file that does not exist, never the default agents/deploy.env (the real FTP password) - after a
  // parser regression on a pushed main this run would otherwise reach the live site; exit 2 comes before the file anyway
  const missing = path.join(os.tmpdir(), 'deploy-test-missing-cli-' + process.pid + '.env');
  assert.equal(fs.existsSync(missing), false);
  for (const argv of [['--help'], ['--check-onyl'], []]) {
    const r = spawnSync(process.execPath, [cli, ...argv, '--env', missing], { encoding: 'utf8' });
    assert.equal(r.status, 2, argv.join(' '));
    assert.equal(r.stdout, '', 'no "deploy <branch> <sha>" line: ' + argv.join(' '));
    assert.match(r.stderr, /Usage: node tools\/deploy\.cjs <mode>/);
    assert.match(r.stderr, /--upload +run the checks, upload the files of app\/ that differ from the live site or are missing there\n +over FTPS to the LIVE site/);
    assert.match(r.stderr, /--zip-changed <file> +like --zip, but only the files that differ from the live site/);
  }
});

// DEPLOY-4: the entries of a zip as name -> bytes (central directory; stored or deflated, as git archive writes them)
function readZip(buf) {
  const zlib = require('node:zlib');
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(eocd >= 0, 'zip end record');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = new Map();
  for (let i = 0; i < count; i++) {
    assert.equal(buf.readUInt32LE(p), 0x02014b50, 'central entry ' + i);
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const n = buf.readUInt16LE(p + 28), e = buf.readUInt16LE(p + 30), c = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + n);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + size);
    if (!name.endsWith('/')) out.set(name, method === 8 ? zlib.inflateRawSync(raw) : Buffer.from(raw));
    p += 46 + n + e + c;
  }
  return out;
}

test('--zip-changed (DEPLOY-4): fake server - a different and a missing file are packed, an identical one not; list with sha256', async () => {
  const git = (...a) => spawnSync('git', a, { cwd: path.resolve(__dirname, '..') });
  const head = git('rev-parse', 'HEAD').stdout.toString().trim();
  const all = d.headBlobs(head);
  const three = ['sw.js', 'index.html', 'manifest.webmanifest'];
  const blobs = new Map(three.map((f) => [f, all.get(f)]));
  const bytes = (f) => git('show', head + ':app/' + f).stdout;
  const live = { '/sw.js': bytes('sw.js'), '/index.html': Buffer.from('<!doctype html>old') }; // manifest: 404
  const auth = 'Basic ' + Buffer.from('u:p').toString('base64');
  const server = http.createServer((req, res) => {
    if (req.headers.authorization !== auth) { res.statusCode = 401; return res.end('login'); }
    if (!(req.url in live)) { res.statusCode = 404; return res.end(); }
    res.end(live[req.url]);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const out = path.join(os.tmpdir(), 'deploy-test-changed-' + process.pid + '-' + Date.now() + '.zip');
  const list = out + '.sha256.txt';
  const indexBefore = git('ls-files', '-s').stdout.toString();
  try {
    const cfg = { url: 'http://127.0.0.1:' + server.address().port + '/', appUser: 'u', appPass: 'p' };
    const changed = d.changedFiles((await d.fetchLive(cfg, three)).entries, blobs);
    assert.deepEqual(changed, ['index.html', 'manifest.webmanifest']);
    const pack = d.packChanged(changed, out, head);
    assert.equal(pack.abs, out);
    assert.deepEqual(pack.only, ['manifest.webmanifest', 'index.html'], 'upload order: index.html last');
    const zip = readZip(fs.readFileSync(out));
    assert.deepEqual([...zip.keys()].sort(), ['index.html', 'manifest.webmanifest'], 'only the changed files, paths as in app/');
    for (const [f, b] of zip) assert.equal(d.gitBlobId(b), all.get(f), f + ' = its git blob byte for byte');
    const sha = (b) => require('node:crypto').createHash('sha256').update(b).digest('hex');
    assert.equal(fs.readFileSync(list, 'utf8'), pack.only.map((f) => sha(bytes(f)) + '  ' + f).join('\n') + '\n');
    assert.throws(() => d.packChanged(changed, out, head), /already exists/);
    fs.unlinkSync(out);
    assert.throws(() => d.packChanged(changed, out, head), /\.sha256\.txt already exists/, 'an old list is never overwritten');
  } finally {
    server.close();
    for (const f of [out, list]) if (fs.existsSync(f)) fs.unlinkSync(f);
  }
  assert.equal(git('ls-files', '-s').stdout.toString(), indexBefore, "the repo's own index is not touched");
  assert.deepEqual(fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith('deploy-zip-index-' + process.pid + '-')), [], 'temporary index removed');
});

test('--zip-changed (DEPLOY-4): nothing changed = refused and no zip; a file not committed in app/ is refused', () => {
  const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: path.resolve(__dirname, '..') }).stdout.toString().trim();
  const out = path.join(os.tmpdir(), 'deploy-test-empty-' + process.pid + '-' + Date.now() + '.zip');
  try {
    assert.match(d.packChanged([], out, head).refused, /^no file differs from the live site/);
    assert.equal(fs.existsSync(out), false, 'no zip written');
    assert.throws(() => d.writeZip(out, [], head), /--zip-changed: no files to pack/);
    assert.throws(() => d.packChanged(['sw.js', 'no-such-file.js'], out, head), /not committed in app\/ at .*: no-such-file\.js/);
    assert.throws(() => d.writeZip(path.resolve(__dirname, '../app/x.zip'), ['sw.js'], head), /--zip-changed: not inside app\//);
  } finally {
    for (const f of [out, out + '.sha256.txt']) if (fs.existsSync(f)) fs.unlinkSync(f);
  }
  assert.deepEqual(fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith('deploy-zip-index-' + process.pid + '-')), [], 'temporary index removed after a refusal too');
});

// DEPLOY-5: --upload sends only the changed files (each one = a separate curl = a separate FTP login), the check
// after it still covers every file. main runs with fakes for git, the live site and the sending - no network, no curl.
test('--upload / --dry-run (DEPLOY-5): only changed or missing files are sent, sw.js and index.html last; then every file is compared', async () => {
  const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: path.resolve(__dirname, '..') }).stdout.toString().trim();
  // sw.js = the real committed one (its CACHE_NAME is read from git); the rest are made up
  const local = { 'sw.js': Buffer.from(d.headText(head, 'sw.js')) };
  for (const f of ['css/app.css', 'img/a.jpg', 'img/b.jpg', 'js/app.js', 'index.html', 'manifest.webmanifest']) local[f] = Buffer.from('new ' + f);
  const blobs = new Map(Object.entries(local).map(([f, b]) => [f, d.gitBlobId(b)]));
  const live = {
    'css/app.css': local['css/app.css'], 'img/a.jpg': local['img/a.jpg'], 'img/b.jpg': local['img/b.jpg'], // the same
    'js/app.js': Buffer.from('old'), 'index.html': Buffer.from('old index'), // different; manifest.webmanifest missing (404)
    'sw.js': Buffer.from("var CACHE_NAME = 'iber-shell-v1';"),
  };
  const expected = ['js/app.js', 'manifest.webmanifest', 'sw.js', 'index.html'];
  let fetched = [];
  const fake = async (url, opts) => {
    if (url === 'http://x.test/') { fetched.push('anon ' + url); return { status: 301, headers: new Headers({ Location: 'https://x.test/' }), arrayBuffer: async () => Buffer.alloc(0) }; }
    const rel = decodeURIComponent(url.replace('https://x.test/', ''));
    fetched.push((opts.headers && opts.headers.Authorization ? '' : 'anon ') + rel); // 'anon ' = without login
    const status = rel === '' ? 401 : rel in live ? 200 : 404;
    // D44: Cache-Control as the server sets it (the lines of tools/htaccess-public.txt)
    return { status, headers: new Headers({ 'Cache-Control': d.expectedCache(rel) }), arrayBuffer: async () => (status === 200 ? live[rel] : Buffer.alloc(0)) };
  };
  const sent = [];
  let pushed = head;
  const io = {
    net: { fetch: fake, tries: 1, pauseMs: 0, timeoutMs: 1000 },
    send: (cfg, rel) => { assert.equal(cfg.host, 'ftp.x.test'); sent.push(rel); live[rel] = local[rel]; },
    checkRepo: () => ({ branch: 'main', sha: head.slice(0, 7), head }),
    pushedHead: () => pushed,
    headBlobs: () => blobs,
  };
  const env = path.join(os.tmpdir(), 'deploy-test-upload-' + process.pid + '-' + Date.now() + '.env');
  fs.writeFileSync(env, 'FTP_HOST=ftp.x.test\nFTP_USER=u\nFTP_PASS=p\nAPP_USER=u\nAPP_PASS=p\nAPP_URL=https://x.test/\n');
  const said = [];
  const log = console.log;
  console.log = (s) => said.push(String(s));
  const run = async (mode) => { said.length = 0; fetched = []; return d.main([mode, '--env', env], io); };
  try {
    // a refusal still stops everything before the first file (here: HEAD not pushed)
    pushed = 'b'.repeat(40);
    assert.equal(await run('--upload'), 1);
    assert.match(said.join('\n'), /REFUSED: HEAD .* is not origin\/main bbbbbbb/);
    assert.deepEqual(sent, [], 'refused: nothing sent');
    pushed = head;

    assert.equal(await run('--dry-run'), 0);
    assert.deepEqual(said.filter((s) => s.startsWith('  would upload ')).map((s) => s.slice(15)), expected);
    assert.ok(said.includes('dry run: 4 of 7 files changed, nothing sent'), said.join('\n'));
    assert.deepEqual(sent, [], 'dry run: nothing sent');

    assert.equal(await run('--upload'), 0, said.join('\n'));
    assert.deepEqual(sent, expected, 'only the changed / missing files, in upload order, index.html last');
    assert.ok(said.includes('uploaded 4 of 7 files; now comparing all of them with the live site'), said.join('\n'));
    const afterUpload = fetched.slice(fetched.lastIndexOf('anon ') + 1); // the requests of checkLive (after its 401 probe)
    assert.deepEqual(afterUpload.filter((r) => !r.startsWith('anon ')).sort(), Object.keys(local).sort(), 'the check after the upload reads every file');
    assert.deepEqual(afterUpload.filter((r) => r.startsWith('anon ')), ['anon manifest.webmanifest', 'anon http://x.test/'],
      'D41: the public files asked without login; D10a: the http address last');
    assert.match(said[said.length - 1], /^deploy check OK: https:\/\/x\.test\/ = app\/ at /);

    sent.length = 0;
    assert.equal(await run('--upload'), 0);
    assert.deepEqual(sent, [], 'nothing changed: nothing sent');
    assert.match(said.join('\n'), /nothing to deploy: https:\/\/x\.test\/ already = app\//);
  } finally {
    console.log = log;
    fs.unlinkSync(env);
  }
  assert.equal(d.IO.send.name, 'upload', 'the real run sends with curl');
  assert.equal(d.IO.net, d.NET);
});

// D41: the check after an upload (and --check-only) asks without login: the files of tools/htaccess-public.txt 200
// (the installed app's icon is built by Google without a login), js/data.js 401
test('checkLive / checkPublic (D41): manifest + icons 200 without login, js/data.js 401, against a local server', async () => {
  const p = d.publicPattern();
  for (const n of ['manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png']) assert.match(n, p);
  for (const n of ['xicon-192.png', 'icon-192.png.bak', 'index.html', 'data.js', 'icon-1920.png']) assert.doesNotMatch(n, p);
  assert.throws(() => d.publicPattern('Satisfy Any\n'), /no <FilesMatch "..."> line in htaccess-public\.txt/);
  assert.deepEqual(d.publicFiles(['index.html', 'img/icons/icon-192.png', 'manifest.webmanifest', 'js/data.js']), ['img/icons/icon-192.png', 'manifest.webmanifest']);

  const files = ['index.html', 'manifest.webmanifest', 'img/icons/icon-192.png', 'js/data.js'];
  const blobs = new Map(files.map((f) => [f, d.gitBlobId(Buffer.from(f))]));
  const auth = 'Basic ' + Buffer.from('u:p').toString('base64');
  let open = new Set(['/manifest.webmanifest', '/img/icons/icon-192.png']); // what the server lets in without login
  // D44: as the server answers since D44 (the Cache-Control of tools/htaccess-public.txt per file); a function to break it
  let cacheControl = (url) => d.expectedCache(url.slice(1));
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push((req.headers.authorization ? '' : 'anon ') + req.url);
    res.setHeader('Cache-Control', cacheControl(req.url));
    if (req.headers.authorization !== auth && !open.has(req.url)) { res.statusCode = 401; return res.end('login'); }
    res.end(req.url.slice(1));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const cfg = { url: 'http://127.0.0.1:' + server.address().port + '/', appUser: 'u', appPass: 'p' };
    assert.deepEqual(await d.checkLive(cfg, files, blobs), [], 'as on the server now: no problem');
    assert.deepEqual(seen.filter((s) => s.startsWith('anon ')), ['anon /', 'anon /manifest.webmanifest', 'anon /img/icons/icon-192.png', 'anon /js/data.js']);

    open = new Set(['/manifest.webmanifest']); // a renamed icon not added to the server list
    assert.deepEqual(await d.checkPublic(cfg, files), ['without login img/icons/icon-192.png answers 401, expected 200 (public for the install, tools/htaccess-public.txt)']);
    open = new Set(['/manifest.webmanifest', '/img/icons/icon-192.png', '/js/data.js']); // a FilesMatch that is too wide
    assert.deepEqual(await d.checkLive(cfg, files, blobs), ['without login js/data.js answers 200, expected 401 (password)']);
    assert.deepEqual(await d.checkPublic(cfg, ['index.html']), ['no file of app/ matches tools/htaccess-public.txt - manifest and icons would stay behind the password']);
    // D10d: the file with prices sent "public" again (the Header line gone from the server)
    open = new Set(['/manifest.webmanifest', '/img/icons/icon-192.png']);
    const asNow = cacheControl;
    cacheControl = (url) => (url === '/js/data.js' ? 'public, max-age=31536000,public' : asNow(url));
    assert.deepEqual(await d.checkLive(cfg, files, blobs), ['js/data.js: Cache-Control "public, max-age=31536000,public", expected "private, no-cache" (tools/htaccess-public.txt, D44)']);
    // D44: as before D44 - ",public" appended by the parent site to everything, images "no-cache"
    cacheControl = () => 'private, no-cache,public';
    assert.deepEqual(await d.checkLive(cfg, files, blobs), [
      'index.html: Cache-Control "private, no-cache,public", expected "private, no-cache" (tools/htaccess-public.txt, D44)',
      'manifest.webmanifest: Cache-Control "private, no-cache,public", expected "private, no-cache" (tools/htaccess-public.txt, D44)',
      'img/icons/icon-192.png: Cache-Control "private, no-cache,public", expected "private, max-age=86400" (tools/htaccess-public.txt, D44)',
      'js/data.js: Cache-Control "private, no-cache,public", expected "private, no-cache" (tools/htaccess-public.txt, D44)']);
    // the images FilesMatch gone from the server: photos "no-cache" again (each one asked at every opening of the grid)
    cacheControl = () => 'private, no-cache';
    assert.deepEqual(await d.checkLive(cfg, files, blobs), ['img/icons/icon-192.png: Cache-Control "private, no-cache", expected "private, max-age=86400" (tools/htaccess-public.txt, D44)']);
    cacheControl = asNow;
    // without the app login the files are not compared, but the public check still runs (it needs no login)
    open = new Set();
    assert.deepEqual(await d.checkLive({ ...cfg, appUser: '' }, files, blobs), ['APP_USER / APP_PASS not set - live files not compared',
      'without login manifest.webmanifest answers 401, expected 200 (public for the install, tools/htaccess-public.txt)',
      'without login img/icons/icon-192.png answers 401, expected 200 (public for the install, tools/htaccess-public.txt)']);
  } finally {
    server.close();
  }
});

// D44: the Cache-Control per file comes from the Header lines of tools/htaccess-public.txt (one source for the check)
test('cacheRules / expectedCache / cacheProblems (D44): Cache-Control per file from tools/htaccess-public.txt, exact, "private" only', () => {
  const rules = d.cacheRules();
  assert.equal(rules.fallback, 'private, no-cache');
  const want = {
    'index.html': 'private, no-cache', 'sw.js': 'private, no-cache', 'manifest.webmanifest': 'private, no-cache',
    'js/data.js': 'private, no-cache', 'css/app.css': 'private, no-cache',
    'img/products/thumbs/5978-c3-front.jpg': 'private, max-age=86400', 'img/success-logo.png': 'private, max-age=86400',
    'img/iber-logo.svg': 'private, max-age=86400', 'img/icons/icon-192.png': 'private, max-age=86400',
    'img/x.jpg.bak': 'private, no-cache', 'notes.txt': 'private, no-cache', // no FilesMatch: the plain line
  };
  for (const [rel, value] of Object.entries(want)) assert.equal(d.expectedCache(rel, rules), value, rel);
  // every file of app/ falls under one of the values the server sends (no file type without a decision)
  const git = (...a) => spawnSync('git', a, { cwd: path.resolve(__dirname, '..') });
  const all = git('ls-tree', '-r', '--name-only', 'HEAD', '--', 'app/').stdout.toString().trim().split('\n').map((f) => f.replace(/^app\//, ''));
  const exts = new Map();
  for (const rel of all) exts.set(rel.replace(/^.*\./, ''), d.expectedCache(rel, rules));
  for (const [ext, value] of exts) {
    assert.equal(value, /^(jpe?g|png|svg|webp|gif)$/.test(ext) ? 'private, max-age=86400' : 'private, no-cache', '.' + ext);
  }

  // a later block wins, as on the server; the public FilesMatch (no Header) changes nothing
  const text = 'Header always set Cache-Control "private, no-cache"\n<FilesMatch "\\.png$">\n  Header always set Cache-Control "private, max-age=60"\n' +
    '</FilesMatch>\n<FilesMatch "^a\\.png$">\n  Header always set Cache-Control "private, max-age=1"\n</FilesMatch>\n';
  const r = d.cacheRules(text);
  assert.deepEqual([d.expectedCache('x/a.png', r), d.expectedCache('b.png', r), d.expectedCache('a.png.js', r)], ['private, max-age=1', 'private, max-age=60', 'private, no-cache']);
  assert.throws(() => d.cacheRules('<FilesMatch "x">\n  Header always set Cache-Control "private"\n</FilesMatch>\n'), /0 "Header always set Cache-Control" line\(s\) outside FilesMatch, expected 1/);
  assert.throws(() => d.cacheRules('Header always set Cache-Control "public, max-age=1"\n'), /must be "private" and not "public"/);
  assert.throws(() => d.cacheRules('Header always set Cache-Control "private"\n<FilesMatch "x">\n  Header always set Cache-Control "private, public"\n</FilesMatch>\n'), /must be "private" and not "public"/);
  assert.throws(() => d.cacheRules('Header always set Cache-Control "no-cache"\n'), /must be "private"/);
  assert.throws(() => d.filesMatchBlocks('<FilesMatch "a">\n<FilesMatch "b">\n</FilesMatch>\n</FilesMatch>\n'), /<FilesMatch> inside <FilesMatch>/);
  assert.throws(() => d.filesMatchBlocks('<FilesMatch "a">\n  Satisfy Any\n'), /<FilesMatch> without <\/FilesMatch>/);
  assert.throws(() => d.filesMatchBlocks('</FilesMatch>\n'), /<\/FilesMatch> without <FilesMatch>/);
  assert.equal(d.filesMatchBlocks('# <FilesMatch "a">\n').length, 0, 'a comment line is not a block');
  assert.match('icon-192.png', d.publicPattern(), 'the public block is the one with "Satisfy Any", not the first or the last');
  assert.doesNotMatch('a.jpg', d.publicPattern());
  const imagesFirst = '<FilesMatch "\\.jpg$">\n  Header always set Cache-Control "private, max-age=1"\n</FilesMatch>\n<FilesMatch "^icon\\.png$">\n  Satisfy Any\n</FilesMatch>\n';
  assert.equal(String(d.publicPattern(imagesFirst)), String(/^icon\.png$/), 'a block before the public one is skipped');

  // only answers 200 are checked; more than 5 wrong = 5 named and a count
  const e = (rel, cacheControl, status = 200) => ({ rel, status, cacheControl });
  assert.deepEqual(d.cacheProblems([e('index.html', 'private, no-cache'), e('a.jpg', 'private, max-age=86400'), e('gone.js', '', 404)], rules), []);
  const many = Array.from({ length: 7 }, (_, i) => e('img/p' + i + '.jpg', 'private, no-cache'));
  const out = d.cacheProblems(many, rules);
  assert.equal(out.length, 6);
  assert.equal(out[0], 'img/p0.jpg: Cache-Control "private, no-cache", expected "private, max-age=86400" (tools/htaccess-public.txt, D44)');
  assert.equal(out[5], '... and 2 more file(s) with another Cache-Control');
});

// D10a: http:// answers 301 to the https address (the server's Rewrite lines, tools/htaccess-public.txt)
test('checkHttpRedirect (D10a): http 301 -> the https address is fine, a password prompt or another target is a problem', async () => {
  let answer;
  const asked = [];
  const net = { fetch: async (url, opts) => { asked.push(url + ' ' + opts.redirect); return answer; }, tries: 1, pauseMs: 0, timeoutMs: 1000 };
  const reply = (status, location) => ({ status, headers: new Headers(location ? { Location: location } : {}), arrayBuffer: async () => Buffer.alloc(0) });
  const cfg = { url: 'https://app.i-ber.de/' };
  assert.equal(d.httpUrl(cfg), 'http://app.i-ber.de/');
  answer = reply(301, 'https://app.i-ber.de/');
  assert.deepEqual(await d.checkHttpRedirect(cfg, net), []);
  assert.deepEqual(asked, ['http://app.i-ber.de/ manual'], 'one request, the redirect is not followed');
  answer = reply(401);
  assert.deepEqual(await d.checkHttpRedirect(cfg, net), ['http://app.i-ber.de/ answers 401, expected 301 -> https://app.i-ber.de/ (tools/htaccess-public.txt, D10a: a login over http goes unencrypted)']);
  answer = reply(302, 'https://app.i-ber.de/');
  assert.match((await d.checkHttpRedirect(cfg, net))[0], /^http:\/\/app\.i-ber\.de\/ answers 302 -> https:\/\/app\.i-ber\.de\/, expected 301/);
  answer = reply(301, 'https://i-ber.de/');
  assert.match((await d.checkHttpRedirect(cfg, net))[0], /answers 301 -> https:\/\/i-ber\.de\/, expected 301 -> https:\/\/app\.i-ber\.de\//);
  asked.length = 0;
  assert.deepEqual(await d.checkHttpRedirect({ url: 'http://127.0.0.1:1/' }, net), [], 'an http site (local test server) is not checked');
  assert.deepEqual(asked, [], 'and nothing is asked');
});

// D9d: files deleted or renamed in app/ stay on the server (an upload never deletes); --orphans lists them
test('appFolders / orphans (D9d): every folder of app/, server names that are neither an app file nor an app folder', () => {
  const files = ['index.html', 'sw.js', 'img/a.jpg', 'img/products/thumbs/x.jpg', 'js/app.js'];
  assert.deepEqual(d.appFolders(files), ['', 'img/', 'img/products/', 'img/products/thumbs/', 'js/']);
  const listing = new Map([
    ['', ['.', '..', '.htaccess', '.htaccess-kopia', '.htaccess-kopia2', '.ftpquota', 'cgi-bin', 'index.html', 'sw.js', 'img', 'js', 'old.html', 'css']],
    ['img/', ['a.jpg', 'products', 'b-old.jpg']],
    ['img/products/', ['thumbs']],
    ['img/products/thumbs/', ['img/products/thumbs/x.jpg', 'img/products/thumbs/y-old.jpg']], // NLST with the folder in front
    ['js/', ['app.js']],
  ]);
  assert.deepEqual(d.orphans(listing, files), ['css', 'img/b-old.jpg', 'img/products/thumbs/y-old.jpg', 'old.html'],
    'a folder that is not in app/ (css) is named too; .htaccess*, .ftpquota and cgi-bin are server files');
  assert.deepEqual(d.orphans(new Map([['', ['index.html']]]), ['index.html']), []);
  for (const n of ['.htaccess', '.htaccess-kopia2', '.ftpquota', 'cgi-bin', '.', '..']) assert.match(n, d.SERVER_ONLY);
  for (const n of ['htaccess', 'x.htaccess', '.ftpquota.bak', 'a.', 'cgi-bin2']) assert.doesNotMatch(n, d.SERVER_ONLY);
});

test('--orphans (D9d): one listing of every folder, the extra names printed, nothing sent, deleted or fetched', async () => {
  const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: path.resolve(__dirname, '..') }).stdout.toString().trim();
  const blobs = new Map(['index.html', 'img/a.jpg', 'img/products/thumbs/x.jpg'].map((f) => [f, d.gitBlobId(Buffer.from(f))]));
  const lists = [];
  const io = {
    net: { fetch: async () => { throw new Error('no HTTP request in --orphans'); }, tries: 1, pauseMs: 0, timeoutMs: 1000 },
    send: () => { throw new Error('nothing is sent in --orphans'); },
    list: (cfg, folders) => {
      lists.push(cfg.host + ' ' + folders.join(','));
      return new Map([['', ['.htaccess', 'index.html', 'img']], ['img/', ['a.jpg', 'products']], ['img/products/', ['thumbs']],
        ['img/products/thumbs/', ['x.jpg', 'old-1.jpg', 'old-2.jpg']]]);
    },
    checkRepo: () => ({ branch: 'main', sha: head.slice(0, 7), head }),
    pushedHead: () => head,
    headBlobs: () => blobs,
  };
  const env = path.join(os.tmpdir(), 'deploy-test-orphans-' + process.pid + '-' + Date.now() + '.env');
  fs.writeFileSync(env, 'FTP_HOST=ftp.x.test\nFTP_USER=u\nFTP_PASS=p\nAPP_URL=https://x.test/\n');
  const said = [];
  const log = console.log;
  console.log = (s) => said.push(String(s));
  try {
    assert.equal(await d.main(['--orphans', '--env', env], io), 0, said.join('\n'));
  } finally {
    console.log = log;
    fs.unlinkSync(env);
  }
  assert.deepEqual(lists, ['ftp.x.test ,img/,img/products/,img/products/thumbs/'], 'one listing call with every folder');
  assert.deepEqual(said.filter((s) => s.startsWith('  only on the server ')), ['  only on the server img/products/thumbs/old-1.jpg', '  only on the server img/products/thumbs/old-2.jpg']);
  assert.match(said[said.length - 1], /^orphans: 2 name\(s\) on the server not in app\/ at [0-9a-f]{7} \(4 folders listed; img\/products\/thumbs\/ 2\) - nothing deleted/);
  assert.equal(d.IO.list, d.listFolders, 'the real run lists with curl');
  assert.equal(d.parseArgs(['--orphans']).mode, 'orphans');
  assert.throws(() => d.parseArgs(['--orphans', '--upload']), /only one mode/);
});

// ---- DEPLOY-6: --delete-orphans ----

test('parseArgs (DEPLOY-6): --delete-orphans with --dry-run is the rehearsal; the real one needs --plan and --backup', () => {
  const r = (...a) => d.parseArgs(a);
  assert.deepEqual([r('--delete-orphans', '--dry-run').mode, r('--delete-orphans', '--dry-run').dryRun], ['delete-orphans', true]);
  assert.deepEqual([r('--dry-run', '--delete-orphans').mode, r('--dry-run', '--delete-orphans').dryRun], ['delete-orphans', true], 'either order');
  const dry = r('--delete-orphans', '--dry-run', '--save-plan', 'p.txt', '--plan', 'old.txt');
  assert.deepEqual([dry.savePlan, dry.plan, dry.backup], [path.resolve('p.txt'), path.resolve('old.txt'), null]);
  const real = r('--delete-orphans', '--plan', 'p.txt', '--backup', 'kopia');
  assert.deepEqual([real.mode, real.dryRun, real.plan, real.backup], ['delete-orphans', false, path.resolve('p.txt'), path.resolve('kopia')]);
  assert.equal(r('--dry-run').mode, 'dry-run', '--dry-run alone is still the upload rehearsal');
  const bad = [
    [['--delete-orphans'], /needs --plan <file> .* and --backup <new folder>/],
    [['--delete-orphans', '--plan', 'p.txt'], /needs --plan/],
    [['--delete-orphans', '--backup', 'k'], /needs --plan/],
    [['--delete-orphans', '--dry-run', '--backup', 'k'], /--backup only for the real deletion/],
    [['--delete-orphans', '--plan', 'p.txt', '--backup', 'k', '--save-plan', 'q.txt'], /--save-plan only with --dry-run/],
    [['--upload', '--plan', 'p.txt'], /--plan only with --delete-orphans/],
    [['--dry-run', '--save-plan', 'p.txt'], /--save-plan only with --delete-orphans/],
    [['--orphans', '--backup', 'k'], /--backup only with --delete-orphans/],
    [['--delete-orphans', '--upload'], /only one mode: --delete-orphans and --upload/],
    [['--delete-orphans', '--orphans'], /only one mode/],
    [['--delete-orphans', '--dry-run', '--dry-run'], /--dry-run given twice/],
    [['--delete-orphans', '--dry-run', '--save-plan'], /--save-plan needs a file name/],
  ];
  for (const [argv, re] of bad) assert.throws(() => d.parseArgs(argv), re, argv.join(' '));
});

test('configLine (DEPLOY-6): quotes and backslashes escaped, a control character (a new option line) refused', () => {
  assert.equal(d.configLine('quote', 'DELE img/a "b"\\c.jpg'), 'quote = "DELE img/a \\"b\\"\\\\c.jpg"');
  assert.equal(d.configLine('output', 'C:\\x\\y.jpg'), 'output = "C:\\\\x\\\\y.jpg"');
  for (const v of ['a\nurl = "ftp://evil/"', 'a\rb', 'a\u0000b', 'a\tb']) assert.throws(() => d.configLine('quote', v), /control character/);
});

test('parseMlsd (DEPLOY-6): the server\'s lines - type, size, name with spaces; "." / ".." out; a line without facts refused', () => {
  const text = [
    'modify=20261129000337;perm=flcdmpe;type=dir;unique=97CUD54002A;UNIX.group=1649;UNIX.groupname=ftp;UNIX.mode=0755;UNIX.owner=1642;UNIX.ownername=ftp; js',
    'modify=20261201070831;perm=flcdmpe;type=cdir;unique=97CUD54087B;UNIX.mode=0755; .',
    'type=pdir;perm=e; ..',
    'modify=20261201070831;perm=adfrw;size=10231;type=file;unique=97CUD54000E;UNIX.mode=0644; iber-logo.svg',
    'Type=File;Size=7; old name; x.jpg',
    'type=OS.unix=symlink;size=9; link',
    'type=file; nosize.jpg',
    '',
  ].join('\r\n');
  assert.deepEqual(d.parseMlsd(text), [
    { name: 'js', type: 'dir', size: null },
    { name: 'iber-logo.svg', type: 'file', size: 10231 },
    { name: 'old name; x.jpg', type: 'file', size: 7 },
    { name: 'link', type: 'os.unix=symlink', size: 9 },
    { name: 'nosize.jpg', type: 'file', size: null },
  ]);
  assert.deepEqual(d.parseMlsd(''), []);
  for (const bad of [' name-only', 'drwxr-xr-x 2 ftp ftp 4096 Dec 1 12:00 js', 'type=file;size=1;']) assert.throws(() => d.parseMlsd(bad), /MLSD line not understood/);
});

// an FTP server in memory: rel path (no trailing '/') -> { type: 'file', bytes } | { type: 'dir' }; base = the app folder
// relative to the login folder (quote commands carry it, URLs do not - ftpUrl adds cfg.dir). Each call of listTyped /
// quote / fetchFiles is one curl run = one login and is logged.
function fakeFtp(spec, base = '') {
  const tree = new Map();
  const addDirs = (rel) => { const p = rel.split('/'); for (let i = 1; i < p.length; i++) tree.set(p.slice(0, i).join('/'), { type: 'dir' }); };
  for (const [rel, v] of Object.entries(spec)) {
    addDirs(rel);
    tree.set(rel.replace(/\/$/, ''), v === 'dir' ? { type: 'dir' } : { type: v.type || 'file', bytes: Buffer.from(v.bytes || v) });
  }
  const parent = (rel) => rel.replace(/\/?[^/]*$/, '');
  const name = (rel) => rel.replace(/^.*\//, '');
  const logins = [];
  const sent = [];
  const strip = (p) => { assert.ok(p.startsWith(base), 'command path ' + p + ' starts with ' + base); return p.slice(base.length); };
  const ftp = {
    tree, logins, sent,
    listTyped: (cfg, folders) => {
      logins.push('list ' + folders.join(','));
      return new Map(folders.map((f) => {
        const dir = f.replace(/\/$/, '');
        if (dir && (!tree.has(dir) || tree.get(dir).type !== 'dir')) throw new Error('FTP listing (MLSD) failed (curl 9): ' + f);
        const kids = [...tree].filter(([rel]) => rel && parent(rel) === dir).sort(([a], [b]) => a.localeCompare(b));
        return [f, kids.map(([rel, v]) => ({ name: name(rel), type: v.type, size: v.type === 'file' ? v.bytes.length : null }))];
      }));
    },
    quote: (cfg, commands) => {
      logins.push('quote ' + commands.length);
      for (const c of commands) {
        const [, verb, arg] = /^(\S+) ?(.*)$/.exec(c);
        const rel = verb === 'TYPE' ? '' : strip(arg);
        const e = tree.get(rel);
        const fail = () => { throw new Error('FTP commands stopped (curl 21): 550 ' + c); };
        if (verb === 'TYPE') { if (arg !== 'I') fail(); } else if (verb === 'SIZE') { if (!e || e.type !== 'file') fail(); } else if (verb === 'DELE') {
          if (!e || e.type !== 'file') fail();
          tree.delete(rel);
        } else if (verb === 'RMD') {
          if (!e || e.type !== 'dir' || [...tree.keys()].some((k) => parent(k) === rel)) fail();
          tree.delete(rel);
        } else fail();
        sent.push(c);
      }
    },
    fetchFiles: (cfg, rels, dir) => {
      logins.push('fetch ' + rels.length);
      for (const rel of rels) {
        const p = d.backupPath(dir, rel);
        fs.mkdirSync(path.dirname(p), { recursive: true });
        fs.writeFileSync(p, ftp.corrupt === rel ? Buffer.from('x') : tree.get(rel).bytes);
      }
    },
  };
  return ftp;
}

const APP6 = { 'index.html': 'new index', 'sw.js': null, 'manifest.webmanifest': '{}', 'img/a.jpg': 'A', 'img/products/thumbs/x.jpg': 'X', 'js/app.js': 'app' };
const ORPHANS6 = {
  'old.html': 'old', 'img/old name.jpg': 'on', 'img/products/thumbs/old-1.jpg': 'o1', 'img/products/thumbs/old-2.jpg': 'o22',
  'img/img/logo.svg': '<svg/>', 'img/img/products/p.jpg': 'pp', 'img/img/empty/': 'dir', 'img/js/app.js': 'old app',
};
const SERVER6 = { '.htaccess': 'AuthType Basic', '.htaccess-kopia3': 'copy', '.ftpquota': '1', 'cgi-bin/x.cgi': 'cgi' };
const PLAN6 = [
  'DELE img/img/products/p.jpg', 'DELE img/products/thumbs/old-1.jpg', 'DELE img/products/thumbs/old-2.jpg',
  'DELE img/img/logo.svg', 'DELE img/js/app.js', 'DELE img/old name.jpg', 'DELE old.html',
  'RMD img/img/empty', 'RMD img/img/products', 'RMD img/img', 'RMD img/js',
];

test('orphanPlan / deleteCommands (DEPLOY-6): orphan folders listed to the bottom, files deepest first, then folders; server files and app/ kept', () => {
  const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: path.resolve(__dirname, '..') }).stdout.toString().trim();
  const app = { ...APP6, 'sw.js': d.headText(head, 'sw.js') };
  const ftp = fakeFtp({ ...app, ...ORPHANS6, ...SERVER6 });
  const files = Object.keys(app);
  const plan = d.orphanPlan(ftp.listTyped({}, d.appFolders(files)), files, (f) => ftp.listTyped({}, f));
  assert.deepEqual(plan.refused, []);
  assert.deepEqual(d.deleteCommands(plan), PLAN6);
  assert.deepEqual(d.deleteCommands(plan, 'sub/app/').slice(0, 1), ['DELE sub/app/img/img/products/p.jpg'], 'base in front of every path');
  assert.deepEqual(plan.files.find((f) => f.rel === 'img/products/thumbs/old-2.jpg'), { rel: 'img/products/thumbs/old-2.jpg', size: 3 });
  assert.deepEqual(ftp.logins, ['list ,img/,img/products/,img/products/thumbs/,js/', 'list img/img/,img/js/', 'list img/img/empty/,img/img/products/'],
    'one login per level of orphan folders');
  for (const keep of ['.htaccess', '.htaccess-kopia3', '.ftpquota', 'cgi-bin', 'cgi-bin/x.cgi', ...files]) {
    assert.ok(!d.deleteCommands(plan).some((c) => c.endsWith(' ' + keep)), keep + ' is not in the plan');
  }
  const none = d.orphanPlan(fakeFtp({ ...app, ...SERVER6 }).listTyped({}, d.appFolders(files)), files, () => assert.fail('nothing to list deeper'));
  assert.deepEqual([none.files, none.dirs, none.refused], [[], [], []]);
});

test('orphanPlan (DEPLOY-6): refuses a server file or a link inside an orphan folder, a file without size and a runaway depth; the last guard throws', () => {
  const files = ['index.html', 'img/a.jpg'];
  const level0 = (more) => new Map([['', [{ name: 'index.html', type: 'file', size: 1 }, { name: 'img', type: 'dir', size: null }, ...more]],
    ['img/', [{ name: 'a.jpg', type: 'file', size: 1 }]]]);
  const plan = d.orphanPlan(level0([{ name: 'old', type: 'dir', size: null }, { name: 'link', type: 'os.unix=symlink', size: 4 },
    { name: 'nosize.jpg', type: 'file', size: null }]), files, (folders) => {
    assert.deepEqual(folders, ['old/']);
    return new Map([['old/', [{ name: '.htaccess', type: 'file', size: 3 }, { name: 'cgi-bin', type: 'dir', size: null }, { name: 'b.jpg', type: 'file', size: 2 }]]]);
  });
  assert.deepEqual(plan.refused, [
    'link: type "os.unix=symlink" (neither a file nor a folder, e.g. a link) - not deleted',
    'nosize.jpg: no size in the listing - the backup could not be checked',
    'old/.htaccess: a server file (.htaccess*, .ftpquota, cgi-bin) inside an orphan folder - not deleted',
    'old/cgi-bin: a server file (.htaccess*, .ftpquota, cgi-bin) inside an orphan folder - not deleted',
  ]);
  let depth = 0;
  const deep = d.orphanPlan(level0([{ name: 'loop', type: 'dir', size: null }]), files, (folders) => {
    depth++;
    return new Map(folders.map((f) => [f, [{ name: 'loop', type: 'dir', size: null }]]));
  });
  assert.equal(depth, d.MAX_DEPTH);
  assert.match(deep.refused[0], /^orphan folders deeper than 12 levels: loop\/loop\//);
  assert.throws(() => d.orphanPlan(level0([{ name: 'old', type: 'dir', size: null }]), files,
    () => new Map([['old/', [{ name: '', type: 'file', size: 1 }]]])), /internal: the plan would delete "old\/" - stopped, nothing deleted/);
});

test('D46: a server name with \\ : .. or reserved characters is refused in the plan; backupPath never leaves the backup folder', async () => {
  const files = ['index.html', 'img/a.jpg'];
  const bad = ['a\\..\\..\\x', 'x:stream', 'q"r', 'a<b', 'a|b', 'a?b', 'a*b', 'trail.', 'trail '];
  for (const name of bad) {
    const level0 = new Map([['', [{ name: 'index.html', type: 'file', size: 1 }, { name: 'img', type: 'dir', size: null }, { name, type: 'file', size: 1 }]],
      ['img/', [{ name: 'a.jpg', type: 'file', size: 1 }]]]);
    const plan = d.orphanPlan(level0, files, () => assert.fail('no listing deeper'));
    assert.equal(plan.refused.length, 1, JSON.stringify(name));
    assert.match(plan.refused[0], /a name that cannot be copied as a plain file/);
    assert.deepEqual([plan.files, plan.dirs], [[], []], JSON.stringify(name) + ' is not planned');
  }
  // a bad name inside an orphan folder: refused, the folder is planned but nothing of it is deleted (the run refuses as a whole)
  const nested = d.orphanPlan(new Map([['', [{ name: 'index.html', type: 'file', size: 1 }, { name: 'img', type: 'dir', size: null }, { name: 'old', type: 'dir', size: null }]],
    ['img/', [{ name: 'a.jpg', type: 'file', size: 1 }]]]), files, () => new Map([['old/', [{ name: 'a:b', type: 'file', size: 1 }]]]));
  assert.equal(nested.refused.length, 1);
  assert.match(nested.refused[0], /"old\/a:b"/);
  // the last guard and backupPath
  assert.throws(() => d.backupPath(path.join(os.tmpdir(), 'bk'), 'a/../../x'), /not a plain file inside/);
  assert.throws(() => d.backupPath(path.join(os.tmpdir(), 'bk'), 'x:stream'), /not a plain file inside/);
  assert.equal(d.backupPath(path.join(os.tmpdir(), 'bk'), 'img/old name.jpg'), path.join(os.tmpdir(), 'bk', 'files', 'img', 'old name.jpg'));
  // the whole run: a bad name on the server = refusal before any copy, DELE or file written
  const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: path.resolve(__dirname, '..') }).stdout.toString().trim();
  const app = { ...APP6, 'sw.js': d.headText(head, 'sw.js') };
  const ftp = fakeFtp({ ...app, ...ORPHANS6, 'x:stream': 'ads', 'a\\..\\..\\evil': 'e' });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-test-d46-'));
  try {
    const planFile = path.join(tmp, 'plan.txt');
    fs.writeFileSync(planFile, PLAN6.join('\n') + '\n');
    const backup = path.join(tmp, 'kopia');
    const r = await runDelete6(['--delete-orphans', '--plan', planFile, '--backup', backup], { app, ftp, live: { ...app } });
    assert.equal(r.code, 1, r.said.join('\n'));
    assert.ok(r.said.some((s) => /a name that cannot be copied/.test(s)), r.said.join('\n'));
    assert.deepEqual(ftp.sent, [], 'no DELE / RMD');
    assert.ok(!ftp.logins.some((l) => l.startsWith('fetch') || l.startsWith('quote')), 'no copy, no commands: ' + ftp.logins);
    assert.equal(fs.existsSync(backup), false, 'nothing written for the backup');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('D47: names that differ only in letter case (file "x" and folder "X/") and Windows device names are refused in the plan, before any copy or DELE', async () => {
  const files = ['index.html', 'img/a.jpg'];
  const top = (more) => new Map([['', [{ name: 'index.html', type: 'file', size: 1 }, { name: 'img', type: 'dir', size: null }, ...more]],
    ['img/', [{ name: 'a.jpg', type: 'file', size: 1 }]]]);
  const file = (name) => ({ name, type: 'file', size: 1 });
  // case: two files, a file and a folder, and a pair inside an orphan folder
  const two = d.orphanPlan(top([file('A.jpg'), file('a.jpg')]), files, () => assert.fail('no listing deeper'));
  assert.equal(two.refused.length, 1);
  assert.match(two.refused[0], /^"(?:A\.jpg" and "a|a\.jpg" and "A)\.jpg": names that differ only in letter case/);
  const mixed = d.orphanPlan(top([file('x'), { name: 'X', type: 'dir', size: null }]), files, () => new Map([['X/', []]]));
  assert.equal(mixed.refused.length, 1);
  assert.match(mixed.refused[0], /"X" and "x"|"x" and "X"/);
  const inner = d.orphanPlan(top([{ name: 'old', type: 'dir', size: null }]), files, () => new Map([['old/', [file('B.jpg'), file('b.JPG')]]]));
  assert.equal(inner.refused.length, 1);
  assert.match(inner.refused[0], /^"old\/(?:B\.jpg" and "old\/b\.JPG|b\.JPG" and "old\/B\.jpg)": names that differ only in letter case/);
  // the same name in two different folders and different names are fine
  const fine = d.orphanPlan(top([{ name: 'old', type: 'dir', size: null }, file('a.jpg')]), files, () => new Map([['old/', [file('a.jpg'), file('b.jpg')]]]));
  assert.deepEqual(fine.refused, []);
  // device names: bare, with an extension, any case, in a folder name and inside an orphan folder
  for (const name of ['CON', 'nul', 'Aux', 'PRN', 'COM1', 'com9', 'LPT3', 'con.txt', 'NUL.tar.gz']) {
    const plan = d.orphanPlan(top([file(name)]), files, () => assert.fail('no listing deeper'));
    assert.equal(plan.refused.length, 1, name);
    assert.match(plan.refused[0], /a name that cannot be copied as a plain file.*device name/);
    assert.deepEqual([plan.files, plan.dirs], [[], []], name + ' is not planned');
  }
  const inDir = d.orphanPlan(top([{ name: 'old', type: 'dir', size: null }]), files, () => new Map([['old/', [file('aux.js')]]]));
  assert.equal(inDir.refused.length, 1);
  assert.match(inDir.refused[0], /"old\/aux\.js"/);
  for (const name of ['console.js', 'conx', 'COM0', 'COM10', 'LPT', 'nulled.png', 'a.con']) {
    assert.deepEqual(d.orphanPlan(top([file(name)]), files, () => assert.fail('no listing deeper')).refused, [], name + ' is an ordinary name');
  }
  assert.throws(() => d.backupPath(path.join(os.tmpdir(), 'bk'), 'img/con.txt'), /not a plain file inside/);
  // the whole run: a case pair on the server = refusal before any copy, DELE or file written
  const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: path.resolve(__dirname, '..') }).stdout.toString().trim();
  const app = { ...APP6, 'sw.js': d.headText(head, 'sw.js') };
  for (const extra of [{ 'Old.JPG': 'one', 'old.jpg': 'two' }, { 'nul.txt': 'dev' }]) {
    const ftp = fakeFtp({ ...app, ...ORPHANS6, ...extra });
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-test-d47-'));
    try {
      const planFile = path.join(tmp, 'plan.txt');
      fs.writeFileSync(planFile, PLAN6.join('\n') + '\n');
      const backup = path.join(tmp, 'kopia');
      const r = await runDelete6(['--delete-orphans', '--plan', planFile, '--backup', backup], { app, ftp, live: { ...app } });
      assert.equal(r.code, 1, r.said.join('\n'));
      assert.ok(r.said.some((s) => /letter case|device name/.test(s)), r.said.join('\n'));
      assert.deepEqual(ftp.sent, [], 'no DELE / RMD');
      assert.ok(!ftp.logins.some((l) => l.startsWith('fetch') || l.startsWith('quote')), 'no copy, no commands: ' + ftp.logins);
      assert.equal(fs.existsSync(backup), false, 'nothing written for the backup');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
});

// main with the fake FTP and a fake live site (as in the DEPLOY-5 test): no network, no curl
async function runDelete6(argv, { app, ftp, live, envExtra = '' }) {
  const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: path.resolve(__dirname, '..') }).stdout.toString().trim();
  const blobs = new Map(Object.entries(app).map(([f, b]) => [f, d.gitBlobId(Buffer.from(b))]));
  const fetched = [];
  const fake = async (url, opts) => {
    if (url === 'http://x.test/') return { status: 301, headers: new Headers({ Location: 'https://x.test/' }), arrayBuffer: async () => Buffer.alloc(0) };
    const rel = decodeURIComponent(url.replace('https://x.test/', ''));
    fetched.push(rel);
    const status = rel === '' ? 401 : rel in live ? 200 : 404;
    return { status, headers: new Headers({ 'Cache-Control': d.expectedCache(rel) }), arrayBuffer: async () => Buffer.from(status === 200 ? live[rel] : '') };
  };
  const io = {
    net: { fetch: fake, tries: 1, pauseMs: 0, timeoutMs: 1000 },
    send: () => assert.fail('nothing is uploaded'),
    list: () => assert.fail('--delete-orphans lists with MLSD'),
    listTyped: ftp.listTyped, quote: ftp.quote, fetchFiles: ftp.fetchFiles,
    checkRepo: () => ({ branch: 'main', sha: head.slice(0, 7), head }),
    pushedHead: () => head,
    headBlobs: () => blobs,
  };
  const env = path.join(os.tmpdir(), 'deploy-test-del-' + process.pid + '-' + Date.now() + '.env');
  fs.writeFileSync(env, 'FTP_HOST=ftp.x.test\nFTP_USER=u\nFTP_PASS=p\nAPP_USER=u\nAPP_PASS=p\nAPP_URL=https://x.test/\n' + envExtra);
  const said = [];
  const log = console.log;
  console.log = (s) => said.push(String(s));
  try {
    const code = await d.main([...argv, '--env', env], io);
    return { code, said, fetched };
  } finally {
    console.log = log;
    fs.unlinkSync(env);
  }
}

test('--delete-orphans --dry-run (DEPLOY-6): live = app/ checked, plan printed and saved, every file asked with SIZE, nothing deleted', async () => {
  const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: path.resolve(__dirname, '..') }).stdout.toString().trim();
  const app = { ...APP6, 'sw.js': d.headText(head, 'sw.js') };
  const ftp = fakeFtp({ ...app, ...ORPHANS6, ...SERVER6 }, 'sub/app/');
  const before = new Map(ftp.tree);
  const planFile = path.join(os.tmpdir(), 'deploy-test-plan-' + process.pid + '-' + Date.now() + '.txt');
  try {
    const r = await runDelete6(['--delete-orphans', '--dry-run', '--save-plan', planFile], { app, ftp, live: { ...app }, envExtra: 'FTP_DIR=sub/app\n' });
    assert.equal(r.code, 0, r.said.join('\n'));
    assert.deepEqual(r.said.filter((s) => s.startsWith('  would ')).map((s) => s.slice(8)), PLAN6);
    assert.equal(r.said[r.said.length - 1], 'dry run: 7 file(s) and 4 folder(s) would be deleted (every file found by its path on the server); plan written to ' + planFile + ' - nothing deleted');
    assert.equal(fs.readFileSync(planFile, 'utf8'), PLAN6.join('\n') + '\n');
    assert.deepEqual(ftp.sent, ['TYPE I', ...['img/img/logo.svg', 'img/img/products/p.jpg', 'img/js/app.js', 'img/old name.jpg', 'img/products/thumbs/old-1.jpg',
      'img/products/thumbs/old-2.jpg', 'old.html'].map((f) => 'SIZE sub/app/' + f)], 'the rehearsal sends the paths the deletion would send (with the app folder)');
    assert.deepEqual(ftp.tree, before, 'nothing deleted');
    assert.deepEqual(ftp.logins.map((l) => l.split(' ')[0]), ['list', 'list', 'list', 'quote']);
    assert.deepEqual(r.fetched.filter(Boolean).sort(), Object.keys(app).sort(), 'every app file compared first (the dry run has no check after)');
    // --save-plan never overwrites; checked before any network or FTP
    ftp.logins.length = 0;
    await assert.rejects(runDelete6(['--delete-orphans', '--dry-run', '--save-plan', planFile], { app, ftp, live: { ...app } }), /--save-plan: .* already exists/);
    assert.deepEqual(ftp.logins, []);
  } finally {
    if (fs.existsSync(planFile)) fs.unlinkSync(planFile);
  }
});

test('--delete-orphans (DEPLOY-6): copy of every file + sha256, then DELE / RMD in plan order, 0 orphans after, every app file checked', async () => {
  const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: path.resolve(__dirname, '..') }).stdout.toString().trim();
  const app = { ...APP6, 'sw.js': d.headText(head, 'sw.js') };
  const ftp = fakeFtp({ ...app, ...ORPHANS6, ...SERVER6 });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-test-del-'));
  const planFile = path.join(tmp, 'plan.txt');
  const backup = path.join(tmp, 'kopia');
  fs.writeFileSync(planFile, PLAN6.join('\r\n') + '\r\n'); // CRLF from Notepad
  try {
    const r = await runDelete6(['--delete-orphans', '--plan', planFile, '--backup', backup], { app, ftp, live: { ...app } });
    assert.equal(r.code, 0, r.said.join('\n'));
    assert.deepEqual(ftp.logins.map((l) => l.split(' ')[0]), ['list', 'list', 'list', 'fetch', 'quote', 'list'], 'fetch before the deletion, one listing after');
    assert.deepEqual(ftp.sent, PLAN6, 'exactly the plan, in its order');
    for (const [rel, v] of Object.entries(ORPHANS6)) {
      assert.equal(ftp.tree.has(rel.replace(/\/$/, '')), false, rel + ' deleted');
      if (v !== 'dir') assert.equal(fs.readFileSync(d.backupPath(backup, rel), 'utf8'), v, rel + ' copied byte for byte');
    }
    for (const keep of [...Object.keys(app), ...Object.keys(SERVER6), 'cgi-bin', 'img', 'img/products', 'img/products/thumbs', 'js']) assert.ok(ftp.tree.has(keep), keep + ' kept');
    const sha = (s) => require('node:crypto').createHash('sha256').update(s).digest('hex');
    const sums = fs.readFileSync(path.join(backup, 'sha256.txt'), 'utf8').trim().split('\n');
    assert.equal(sums.length, 7);
    assert.ok(sums.includes(sha('o22') + '  img/products/thumbs/old-2.jpg'));
    assert.equal(fs.readFileSync(path.join(backup, 'plan.txt'), 'utf8'), PLAN6.join('\n') + '\n');
    assert.ok(r.said.includes('deleted: 7 file(s) and 4 folder(s)'), r.said.join('\n'));
    assert.equal(r.said[r.said.length - 1], 'delete check OK: no orphans left, https://x.test/ = app/ at ' + head.slice(0, 7) + '; copies in ' + backup);
    // a second run: the backup folder exists = refused before anything
    ftp.logins.length = 0;
    await assert.rejects(runDelete6(['--delete-orphans', '--plan', planFile, '--backup', backup], { app, ftp, live: { ...app } }), /--backup: .* already exists/);
    assert.deepEqual(ftp.logins, []);
  } finally {
    for (const rel of [...Object.keys(ORPHANS6).filter((r) => ORPHANS6[r] !== 'dir')]) { const p = d.backupPath(backup, rel); if (fs.existsSync(p)) fs.unlinkSync(p); }
    for (const f of ['sha256.txt', 'plan.txt']) if (fs.existsSync(path.join(backup, f))) fs.unlinkSync(path.join(backup, f));
    for (const dir of ['files/img/img/products', 'files/img/img', 'files/img/js', 'files/img/products/thumbs', 'files/img/products', 'files/img', 'files', '']) {
      if (fs.existsSync(path.join(backup, dir))) fs.rmdirSync(path.join(backup, dir));
    }
    fs.unlinkSync(planFile);
    fs.rmdirSync(tmp);
  }
});

test('--delete-orphans (DEPLOY-6) refuses and deletes nothing: live != app/, a line outside the plan, a bad copy; a stopped deletion fails the check', async () => {
  const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: path.resolve(__dirname, '..') }).stdout.toString().trim();
  const app = { ...APP6, 'sw.js': d.headText(head, 'sw.js') };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-test-ref-'));
  const planFile = path.join(tmp, 'plan.txt');
  const backups = [];
  const backup = () => { const b = path.join(tmp, 'kopia' + backups.length); backups.push(b); return b; };
  try {
    // (a) the live site is not app/ (js/app.js differs): no FTP at all
    let ftp = fakeFtp({ ...app, ...ORPHANS6, ...SERVER6 });
    let r = await runDelete6(['--delete-orphans', '--dry-run'], { app, ftp, live: { ...app, 'js/app.js': 'older' } });
    assert.equal(r.code, 1);
    assert.match(r.said.join('\n'), /REFUSED: 1 file\(s\) of app\/ differ from the live site or are missing there \(js\/app\.js\) - the live version may still use names/);
    assert.match(r.said.join('\n'), /REFUSED: 1 file\(s\) differ from the live site, but CACHE_NAME is still/, 'the upload refusals come too');
    assert.equal(r.said[r.said.length - 1], 'delete-orphans refused (2) - nothing listed or deleted');
    assert.deepEqual(ftp.logins, []);

    // (b) the server has an orphan the reviewed plan does not: refused after the listing, nothing fetched or deleted
    fs.writeFileSync(planFile, PLAN6.filter((l) => l !== 'DELE old.html').join('\n') + '\nDELE gone.jpg\n');
    ftp = fakeFtp({ ...app, ...ORPHANS6, ...SERVER6 });
    r = await runDelete6(['--delete-orphans', '--plan', planFile, '--backup', backup()], { app, ftp, live: { ...app } });
    assert.equal(r.code, 1);
    assert.ok(r.said.includes('  already gone (in the plan, not on the server): DELE gone.jpg'), r.said.join('\n'));
    assert.match(r.said.join('\n'), /REFUSED: 1 line\(s\) not in the plan .*plan\.txt: DELE old\.html - orphans nobody reviewed: ask before deleting them/);
    assert.deepEqual(ftp.logins.map((l) => l.split(' ')[0]), ['list', 'list', 'list']);
    assert.equal(fs.existsSync(backups[0]), false, 'no backup folder made');
    // the same plan in the dry run: refused too (the check works without --backup)
    r = await runDelete6(['--delete-orphans', '--dry-run', '--plan', planFile], { app, ftp, live: { ...app } });
    assert.equal(r.code, 1);
    assert.deepEqual(ftp.sent, [], 'no SIZE, no DELE');

    // (c) a copy that does not match the listed size: nothing deleted
    fs.writeFileSync(planFile, PLAN6.join('\n') + '\n');
    ftp = fakeFtp({ ...app, ...ORPHANS6, ...SERVER6 });
    ftp.corrupt = 'img/products/thumbs/old-2.jpg';
    r = await runDelete6(['--delete-orphans', '--plan', planFile, '--backup', backup()], { app, ftp, live: { ...app } });
    assert.equal(r.code, 1);
    assert.match(r.said.join('\n'), /REFUSED: backup img\/products\/thumbs\/old-2\.jpg: copy has 1 bytes, the server listed 3/);
    assert.deepEqual(ftp.sent, [], 'nothing deleted');

    // (d) the deletion stops half way (a file appeared in an orphan folder after the listing): RMD refused, the check fails
    ftp = fakeFtp({ ...app, ...ORPHANS6, ...SERVER6 });
    const quote = ftp.quote;
    ftp.quote = (cfg, cmds) => { ftp.tree.set('img/js/late.js', { type: 'file', bytes: Buffer.from('late') }); return quote(cfg, cmds); };
    r = await runDelete6(['--delete-orphans', '--plan', planFile, '--backup', backup()], { app, ftp, live: { ...app } });
    assert.equal(r.code, 1);
    assert.deepEqual(ftp.sent, PLAN6.slice(0, PLAN6.indexOf('RMD img/js')), 'stopped at RMD img/js');
    assert.ok(r.said.includes('  still on the server: DELE img/js/late.js'), r.said.join('\n'));
    assert.ok(r.said.includes('  still on the server: RMD img/js'));
    assert.match(r.said[r.said.length - 1], /^delete check FAILED \(2\) - the copies are in /);
    assert.match(r.said.join('\n'), /CHECK: FTP commands stopped \(curl 21\): 550 RMD img\/js/);
  } finally {
    const rm = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) rm(p); else fs.unlinkSync(p); } fs.rmdirSync(dir); };
    // only the test's own mkdtemp folder (a fresh name under os.tmpdir(), never a project folder)
    assert.ok(path.dirname(tmp) === os.tmpdir() && path.basename(tmp).startsWith('deploy-test-ref-'), 'cleanup only in its own temp folder: ' + tmp);
    rm(tmp);
  }
});

test('--delete-orphans (DEPLOY-6): a plan file that is missing or not a plan is refused before any network', async () => {
  const missing = path.join(os.tmpdir(), 'deploy-test-noplan-' + process.pid + '.txt');
  assert.throws(() => d.readPlan(missing), /--plan: .* does not exist \(write it with --delete-orphans --dry-run --save-plan\)/);
  const bad = path.join(os.tmpdir(), 'deploy-test-badplan-' + process.pid + '-' + Date.now() + '.txt');
  fs.writeFileSync(bad, 'DELE a.jpg\nrm -rf img\n');
  try {
    assert.throws(() => d.readPlan(bad), /--plan: line not understood: "rm -rf img"/);
    const ftp = fakeFtp({ 'index.html': 'i' });
    await assert.rejects(runDelete6(['--delete-orphans', '--plan', bad, '--backup', path.join(os.tmpdir(), 'never-made-' + process.pid)], { app: { 'index.html': 'i' }, ftp, live: {} }), /line not understood/);
    assert.deepEqual(ftp.logins, []);
  } finally {
    fs.unlinkSync(bad);
  }
  assert.equal(d.IO.listTyped, d.listTyped);
  assert.equal(d.IO.quote, d.ftpQuote);
  assert.equal(d.IO.fetchFiles, d.fetchFiles);
});
