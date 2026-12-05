// BACKEND-3a: the PHP API skeleton (server/) under PHP 8.4's built-in web server, laid out as on the server:
//   <tmp>/domains/i-ber.de/iber-backend/            = server/ + config.php (+ VERSION)
//   <tmp>/domains/i-ber.de/public_html/app/api/     = server/public-api/index.php (the only public file)
// PHP comes from agents/php/8.4 (outside git; decision S2 BACKEND-2) or IBER_PHP. No PHP = these tests FAIL, never skip:
// the gates must not be green without the backend's tests.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const { spawn, spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
// IBER_SERVER_DIR: run the same tests on a changed copy of server/ (the mutations of the step's verify.sh)
const SERVER = process.env.IBER_SERVER_DIR || path.join(ROOT, 'server');
const PHP = process.env.IBER_PHP
  || path.join(ROOT, 'agents', 'php', '8.4', process.platform === 'win32' ? 'php.exe' : 'php');
const ORIGIN = 'https://app.i-ber.de';
const SECRET = 'SECRET-d41f7a';

const GOOD_CONFIG = `<?php
return [
    'base_path' => '/api',
    'allowed_origins' => ['${ORIGIN}'],
    'cookie_secure' => true,
    'db' => ['host' => '127.0.0.1', 'port' => 3308, 'name' => 'x', 'user' => 'x', 'password' => '${SECRET}'],
];
`;

function needPhp() {
  assert.ok(fs.existsSync(PHP),
    `PHP 8.4 not found at ${PHP} - the backend tests need it (portable PHP in agents/php/8.4, outside git, or IBER_PHP=<php>)`);
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

// One request with exactly the headers given (node:http adds only Host / Content-Length / Connection).
function req(port, method, urlPath, headers = {}, body) {
  return new Promise((resolve, reject) => {
    const h = { ...headers };
    if (body !== undefined) h['Content-Length'] = Buffer.byteLength(body);
    const r = http.request({ host: '127.0.0.1', port, method, path: urlPath, headers: h }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    r.on('error', reject);
    if (body !== undefined) r.write(body);
    r.end();
  });
}

// Lays out a server in a fresh mkdtemp folder and starts php -S on it; stop() ends php and removes only that folder.
async function startServer({ config = GOOD_CONFIG, version, backend = true } = {}) {
  needPhp();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iber-server-test-'));
  const domain = path.join(tmp, 'domains', 'i-ber.de');
  const backendDir = path.join(domain, 'iber-backend');
  const apiDir = path.join(domain, 'public_html', 'app', 'api');
  fs.mkdirSync(apiDir, { recursive: true });
  fs.copyFileSync(path.join(SERVER, 'public-api', 'index.php'), path.join(apiDir, 'index.php'));
  if (backend) {
    fs.cpSync(SERVER, backendDir, { recursive: true });
    if (config !== null) fs.writeFileSync(path.join(backendDir, 'config.php'), config);
    if (version !== undefined) fs.writeFileSync(path.join(backendDir, 'VERSION'), version);
  }
  const port = await freePort();
  const docroot = path.join(domain, 'public_html', 'app');
  const child = spawn(PHP, ['-S', `127.0.0.1:${port}`, '-t', docroot, path.join(apiDir, 'index.php')],
    { stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (c) => { out += c; });
  child.stderr.on('data', (c) => { out += c; });
  const stop = () => new Promise((resolve) => {
    const done = () => {
      // only the test's own mkdtemp folder (a fresh name under os.tmpdir(), never a project folder)
      fs.rmSync(tmp, { recursive: true, force: true });
      resolve();
    };
    if (child.exitCode !== null) return done();
    child.once('exit', done);
    child.kill();
  });
  for (let i = 0; ; i++) {
    try {
      await req(port, 'GET', '/api/health');
      break;
    } catch (e) {
      if (i >= 100 || child.exitCode !== null) {
        await stop();
        throw new Error(`php -S did not start: ${e.message}\n${out}`);
      }
      await new Promise((r) => setTimeout(r, 50));
    }
  }
  const log = () => {
    const f = path.join(backendDir, 'log', 'php-error.log');
    return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
  };
  return { port, tmp, backendDir, stop, log };
}

const EXPECTED_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
};

function assertApiHeaders(res, label) {
  for (const [name, value] of Object.entries(EXPECTED_HEADERS)) {
    assert.strictEqual(res.headers[name], value, `${label}: header ${name}`);
  }
  assert.strictEqual(res.headers['x-powered-by'], undefined, `${label}: no X-Powered-By`);
}

function assertNoLeak(res, s, label) {
  for (const bad of [SECRET, 'config.php', 'bootstrap', 'iber-backend', s ? s.tmp : '\u0000', 'Stack', 'Fatal', 'Warning', 'Exception', '<br']) {
    assert.ok(!res.body.includes(bad), `${label}: body must not contain "${bad}": ${res.body}`);
  }
}

// a session cookie from a GET /api/csrf answer: "iber_sid=<id>"
function sessionCookie(res) {
  const set = res.headers['set-cookie'] || [];
  const c = set.find((x) => x.startsWith('iber_sid='));
  return c ? c.split(';')[0] : null;
}

test('PHP for the backend tests is there (agents/php/8.4 or IBER_PHP) and is 8.4', () => {
  needPhp();
  const r = spawnSync(PHP, ['-r', 'echo PHP_VERSION_ID >= 80400 ? "ok" : PHP_VERSION;'], { encoding: 'utf8' });
  assert.strictEqual(r.stdout, 'ok', `PHP at ${PHP} is not 8.4+: ${r.stdout}${r.stderr}`);
});

test('every PHP file of server/ passes php -l', () => {
  needPhp();
  const files = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.php')) files.push(p);
    }
  };
  walk(SERVER);
  assert.ok(files.length >= 8, `php files found: ${files.length}`);
  for (const f of files) {
    const r = spawnSync(PHP, ['-l', f], { encoding: 'utf8' });
    assert.strictEqual(r.status, 0, `php -l ${f}: ${r.stdout}${r.stderr}`);
  }
});

test('GET /api/health = {"ok":true,"version"} and nothing else, with the API headers, without a session cookie', async () => {
  const s = await startServer();
  try {
    const res = await req(s.port, 'GET', '/api/health');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body, '{"ok":true,"version":"dev"}');
    assertApiHeaders(res, 'health');
    assert.strictEqual(res.headers['set-cookie'], undefined, 'health starts no session');
    const q = await req(s.port, 'GET', '/api/health?x=1');
    assert.strictEqual(q.body, '{"ok":true,"version":"dev"}', 'a query string does not change the route');
  } finally {
    await s.stop();
  }
});

test('GET /api/health reports the VERSION file the deploy writes; a VERSION that is no version = 500', async () => {
  const s = await startServer({ version: 'a275515\n' });
  try {
    const res = await req(s.port, 'GET', '/api/health');
    assert.strictEqual(res.body, '{"ok":true,"version":"a275515"}');
  } finally {
    await s.stop();
  }
  const bad = await startServer({ version: '<script>x</script>' });
  try {
    const res = await req(bad.port, 'GET', '/api/health');
    assert.strictEqual(res.status, 500);
    assert.strictEqual(res.body, '{"ok":false,"error":"server_error"}');
  } finally {
    await bad.stop();
  }
});

test('unknown routes = 404 JSON with the API headers (also outside /api and look-alike prefixes)', async () => {
  const s = await startServer();
  try {
    for (const p of ['/api/nope', '/api', '/api/', '/api/health/', '/api/HEALTH', '/apiX/health', '/health', '/', '/api/../api/healthx']) {
      const res = await req(s.port, 'GET', p);
      assert.strictEqual(res.status, 404, `GET ${p}`);
      assert.strictEqual(res.body, '{"ok":false,"error":"not_found"}', `GET ${p}`);
      assertApiHeaders(res, `GET ${p}`);
    }
  } finally {
    await s.stop();
  }
});

test('a known path with another method = 405 JSON with Allow (after the write guard)', async () => {
  const s = await startServer();
  try {
    const tok = await req(s.port, 'GET', '/api/csrf');
    const cookie = sessionCookie(tok);
    const token = JSON.parse(tok.body).csrf;
    for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const res = await req(s.port, m, '/api/health',
        { Origin: ORIGIN, 'Content-Type': 'application/json', 'X-CSRF-Token': token, Cookie: cookie }, '{}');
      assert.strictEqual(res.status, 405, m);
      assert.strictEqual(res.body, '{"ok":false,"error":"method_not_allowed"}', m);
      assert.strictEqual(res.headers.allow, 'GET', m);
      assertApiHeaders(res, m);
    }
  } finally {
    await s.stop();
  }
});

test('500 = {"ok":false,"error":"server_error"} with the API headers; the detail only in iber-backend/log', async () => {
  const cases = [
    ['config throws', `<?php throw new RuntimeException('${SECRET} broken');`, SECRET],
    ['config with a warning (undefined variable)', `<?php return ['base_path' => $${SECRET.replace('-', '_')}];`, SECRET.replace('-', '_')],
    ['config with a syntax error', `<?php return [ '${SECRET}' `, 'ParseError'],
    ['config not an array', '<?php return 42;', 'does not return an array'],
    ['config with a bad origin', `<?php return ['base_path' => '/api', 'allowed_origins' => ['https://app.i-ber.de/']];`, 'not an origin'],
    ['config missing', null, 'config file missing'],
    ['fatal error (memory)', "<?php ini_set('memory_limit', '16M'); $x = str_repeat('x', 64 * 1024 * 1024); return [];", 'Allowed memory size'],
    // zend.exception_ignore_args: a value passed to a function (from 3b: the database password) never lands in the log's trace
    ['exception with an argument', `<?php function connect(string $password) { throw new RuntimeException('connect failed'); } return connect('${SECRET}');`,
      'connect failed', SECRET],
  ];
  for (const [label, config, inLog, notInLog] of cases) {
    const s = await startServer({ config });
    try {
      for (const p of ['/api/health', '/api/nope']) {
        const res = await req(s.port, 'GET', p);
        assert.strictEqual(res.status, 500, `${label} ${p}: ${res.body}`);
        assert.strictEqual(res.body, '{"ok":false,"error":"server_error"}', `${label} ${p}`);
        assertApiHeaders(res, `${label} ${p}`);
        assertNoLeak(res, s, `${label} ${p}`);
      }
      assert.ok(s.log().includes(inLog), `${label}: log has "${inLog}":\n${s.log()}`);
      if (notInLog) assert.ok(!s.log().includes(notInLog), `${label}: log must not have "${notInLog}":\n${s.log()}`);
    } finally {
      await s.stop();
    }
  }
});

test('no iber-backend next to public_html = 500 without a body that shows a path or an error', async () => {
  const s = await startServer({ backend: false });
  try {
    const res = await req(s.port, 'GET', '/api/health');
    assert.strictEqual(res.status, 500);
    assertNoLeak(res, s, 'no backend');
    assert.strictEqual(res.body, '');
  } finally {
    await s.stop();
  }
});

test('GET /api/csrf: one token per session, cookie HttpOnly + Secure + SameSite=Strict + Path=/api, session file in iber-backend/sessions', async () => {
  const s = await startServer();
  try {
    const a = await req(s.port, 'GET', '/api/csrf');
    assert.strictEqual(a.status, 200);
    assertApiHeaders(a, 'csrf');
    const token = JSON.parse(a.body).csrf;
    assert.match(token, /^[0-9a-f]{64}$/);
    assert.deepStrictEqual(Object.keys(JSON.parse(a.body)), ['ok', 'csrf']);
    const set = a.headers['set-cookie'];
    assert.strictEqual(set.length, 1);
    assert.match(set[0], /^iber_sid=[A-Za-z0-9,-]{20,}; path=\/api; secure; HttpOnly; SameSite=Strict$/);
    const cookie = sessionCookie(a);
    const b = await req(s.port, 'GET', '/api/csrf', { Cookie: cookie });
    assert.strictEqual(JSON.parse(b.body).csrf, token, 'same session = same token');
    const c = await req(s.port, 'GET', '/api/csrf');
    assert.notStrictEqual(JSON.parse(c.body).csrf, token, 'new session = new token');
    const sessions = fs.readdirSync(path.join(s.backendDir, 'sessions'));
    assert.ok(sessions.some((f) => f === `sess_${cookie.split('=')[1]}`), `session file in iber-backend/sessions: ${sessions}`);
    // use_strict_mode: an id the server never made is not taken over
    const forged = await req(s.port, 'GET', '/api/csrf', { Cookie: 'iber_sid=attackerchosenid1234567890' });
    const forgedSet = forged.headers['set-cookie'] || [];
    assert.ok(forgedSet.length === 1 && !forgedSet[0].includes('attackerchosenid'), `forged id replaced: ${forgedSet}`);
  } finally {
    await s.stop();
  }
});

test('writes: Origin missing / foreign = 403, not JSON = 415, CSRF missing / wrong / foreign session = 403, all good = passes the guard', async () => {
  const s = await startServer();
  try {
    const t1 = await req(s.port, 'GET', '/api/csrf');
    const cookie = sessionCookie(t1);
    const token = JSON.parse(t1.body).csrf;
    const t2 = await req(s.port, 'GET', '/api/csrf');
    const otherCookie = sessionCookie(t2);
    const otherToken = JSON.parse(t2.body).csrf;
    const good = { Origin: ORIGIN, 'Content-Type': 'application/json', 'X-CSRF-Token': token, Cookie: cookie };
    const without = (name) => Object.fromEntries(Object.entries(good).filter(([k]) => k !== name));
    const cases = [
      ['no Origin', without('Origin'), 403, 'origin_missing'],
      ['empty Origin', { ...good, Origin: '' }, 403, 'origin_missing'],
      ['foreign Origin', { ...good, Origin: 'https://evil.example' }, 403, 'origin_denied'],
      ['look-alike Origin', { ...good, Origin: 'https://app.i-ber.de.evil.example' }, 403, 'origin_denied'],
      ['http Origin', { ...good, Origin: 'http://app.i-ber.de' }, 403, 'origin_denied'],
      ['Origin with slash', { ...good, Origin: 'https://app.i-ber.de/' }, 403, 'origin_denied'],
      ['Origin null', { ...good, Origin: 'null' }, 403, 'origin_denied'],
      ['no Content-Type', without('Content-Type'), 415, 'json_required'],
      ['form Content-Type', { ...good, 'Content-Type': 'application/x-www-form-urlencoded' }, 415, 'json_required'],
      ['text/plain', { ...good, 'Content-Type': 'text/plain' }, 415, 'json_required'],
      ['multipart', { ...good, 'Content-Type': 'multipart/form-data; boundary=x' }, 415, 'json_required'],
      ['no token', without('X-CSRF-Token'), 403, 'csrf_missing'],
      ['wrong token', { ...good, 'X-CSRF-Token': 'f'.repeat(64) }, 403, 'csrf_invalid'],
      ['token without the session cookie', without('Cookie'), 403, 'csrf_invalid'],
      ['token of another session', { ...good, 'X-CSRF-Token': otherToken }, 403, 'csrf_invalid'],
      ['session of another token', { ...good, Cookie: otherCookie }, 403, 'csrf_invalid'],
      ['forged session id', { ...good, Cookie: 'iber_sid=attackerchosenid1234567890' }, 403, 'csrf_invalid'],
    ];
    for (const m of ['POST', 'DELETE']) {
      for (const [label, headers, status, error] of cases) {
        const res = await req(s.port, m, '/api/health', headers, '{}');
        assert.strictEqual(res.status, status, `${m} ${label}: ${res.body}`);
        assert.strictEqual(res.body, JSON.stringify({ ok: false, error }), `${m} ${label}`);
        assertApiHeaders(res, `${m} ${label}`);
      }
    }
    // all good: the guard lets it through - the route decides (health has no POST = 405, unknown = 404)
    const ok1 = await req(s.port, 'POST', '/api/health', good, '{}');
    assert.strictEqual(ok1.status, 405);
    const ok2 = await req(s.port, 'POST', '/api/nope', { ...good, 'Content-Type': 'application/json; charset=utf-8' }, '{}');
    assert.strictEqual(ok2.status, 404);
    // unknown path without the guard's headers = 403, not 404: a write never reaches routing unchecked
    const bad = await req(s.port, 'POST', '/api/nope', without('Origin'), '{}');
    assert.strictEqual(bad.status, 403);
    // reads are not guarded
    const read = await req(s.port, 'GET', '/api/health', { Origin: 'https://evil.example' });
    assert.strictEqual(read.status, 200);
  } finally {
    await s.stop();
  }
});

test('check-env.php: all ok with the PHP of the stack (exit 0); without extensions it names them and exits 1', () => {
  needPhp();
  const script = path.join(SERVER, 'bin', 'check-env.php');
  const ok = spawnSync(PHP, [script], { encoding: 'utf8' });
  assert.strictEqual(ok.status, 0, ok.stdout + ok.stderr);
  const lines = ok.stdout.trim().split(/\r?\n/);
  assert.strictEqual(lines.filter((l) => l.startsWith('ok      ')).length, 7, ok.stdout);
  for (const name of ['PHP >= 8.4', 'extension pdo_mysql', 'extension sodium', 'extension openssl', 'extension mbstring',
    'extension intl', 'password_hash Argon2id']) {
    assert.ok(lines.some((l) => l.startsWith('ok      ' + name)), `${name}: ${ok.stdout}`);
  }
  assert.strictEqual(lines.at(-1), 'ALL OK');
  // php -n = no php.ini = no extension DLLs: the missing ones are named, exit 1
  const bare = spawnSync(PHP, ['-n', script], { encoding: 'utf8' });
  assert.strictEqual(bare.status, 1, bare.stdout + bare.stderr);
  for (const name of ['pdo_mysql', 'sodium', 'openssl', 'mbstring', 'intl']) {
    assert.ok(bare.stdout.includes('missing extension ' + name), `${name}: ${bare.stdout}`);
  }
  assert.match(bare.stdout.trim().split(/\r?\n/).at(-1), /^\d+ MISSING$/);
});

test('config: no database host or port in the code, port 3308 only in the example; real config and VERSION never in git', () => {
  const code = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else code.push(p);
    }
  };
  walk(SERVER);
  for (const f of code) {
    const text = fs.readFileSync(f, 'utf8');
    assert.ok(!text.includes('3306'), `${f} mentions 3306`);
    if (path.basename(f) !== 'config.example.php') assert.ok(!/\b3308\b/.test(text), `${f}: port only in the config`);
  }
  const example = fs.readFileSync(path.join(SERVER, 'config.example.php'), 'utf8');
  assert.match(example, /'port' => 3308,/);
  assert.match(example, /'password' => '',/);
  assert.match(example, /'allowed_origins' => \['https:\/\/app\.i-ber\.de'\],/);
  const ignore = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8').split(/\r?\n/);
  for (const line of ['server/config.php', 'server/VERSION', 'server/log/', 'server/sessions/']) {
    assert.ok(ignore.includes(line), `.gitignore has ${line}`);
  }
  // the public entry: one constant for the path, one require, nothing else of the backend in public_html
  const index = fs.readFileSync(path.join(SERVER, 'public-api', 'index.php'), 'utf8');
  assert.strictEqual((index.match(/\brequire\b/g) || []).length, 1);
  assert.match(index, /^const IBER_BACKEND_DIR = __DIR__ \. '\/\.\.\/\.\.\/\.\.\/iber-backend';$/m);
  assert.match(index, /^require IBER_BACKEND_DIR \. '\/bootstrap\.php';$/m);
  assert.deepStrictEqual(fs.readdirSync(path.join(SERVER, 'public-api')).sort(), ['.htaccess', 'index.php']);
});
