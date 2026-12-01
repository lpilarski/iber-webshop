// tools/serve.cjs (D5): a NUL byte is a 400 and the server lives on; 127.0.0.1 only unless --lan. Run: node --test test/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const s = require('../tools/serve.cjs');

const CLI = path.resolve(__dirname, '../tools/serve.cjs');

// raw GET over a socket: the path goes to the server exactly as written (fetch would normalise it)
function get(port, rawPath, host = '127.0.0.1') {
  return new Promise((resolve, reject) => {
    // write, not end: a half-closed socket is dropped by the server before an async answer; "Connection: close" ends it
    const sock = net.connect(port, host, () => sock.write('GET ' + rawPath + ' HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'));
    let data = '';
    sock.on('data', (c) => { data += c; });
    sock.on('end', () => resolve(Number(/^HTTP\/1\.1 (\d+)/.exec(data)?.[1] || 0)));
    sock.on('error', reject);
  });
}

test('parseServeArgs: 127.0.0.1:8080 by default, a port, --lan = all interfaces; anything else is refused', () => {
  assert.deepEqual(s.parseServeArgs([]), { port: 8080, host: '127.0.0.1' });
  assert.deepEqual(s.parseServeArgs(['9000']), { port: 9000, host: '127.0.0.1' });
  assert.deepEqual(s.parseServeArgs(['--lan', '9000']), { port: 9000, host: '0.0.0.0' });
  for (const bad of [['--lna'], ['80x'], ['0'], ['70000'], ['8080', '8081']]) {
    assert.throws(() => s.parseServeArgs(bad), /unknown argument/, bad.join(' '));
  }
});

test('handle: /a%00b is a 400 and the server still answers afterwards; outside app/ is 403; missing is 404', async () => {
  const server = s.createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  try {
    assert.equal(await get(port, '/a%00b'), 400);
    assert.equal(await get(port, '/js/%00'), 400);
    assert.equal(await get(port, '/'), 200, 'still alive after the NUL requests');
    assert.equal(await get(port, '/..%2fREADME.md'), 403);
    assert.equal(await get(port, '/no-such-file.js'), 404);
    assert.equal(await get(port, '/%E0%A4%A'), 400, 'a broken escape');
  } finally {
    server.close();
  }
});

// a free port: listen on 0, read it, close
async function freePort() {
  const srv = net.createServer();
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  await new Promise((r) => srv.close(r));
  return port;
}

function lanAddress() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) return a.address;
  }
  return '';
}

async function startCli(args) {
  const p = spawn(process.execPath, [CLI, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  p.stdout.on('data', (c) => { out += c; });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('serve.cjs did not start: ' + out)), 5000);
    p.stdout.on('data', () => { if (out.includes('serving app/')) { clearTimeout(t); resolve(); } });
  });
  return { p, out: () => out };
}

test('the command line: 127.0.0.1 only by default, the network address answers only with --lan', async (t) => {
  const lan = lanAddress();
  const port = await freePort();
  const one = await startCli([String(port)]);
  try {
    assert.match(one.out(), /this computer only; --lan for the network/);
    assert.equal(await get(port, '/'), 200);
    if (lan) await assert.rejects(get(port, '/', lan), /ECONNREFUSED|EADDRNOTAVAIL/, 'not reachable from ' + lan);
  } finally {
    one.p.kill();
  }
  if (!lan) return t.skip('no network address on this machine - the --lan half is not checked');
  const port2 = await freePort();
  const two = await startCli([String(port2), '--lan']);
  try {
    assert.match(two.out(), /every network interface \(--lan\)/);
    assert.equal(await get(port2, '/', lan), 200);
  } finally {
    two.p.kill();
  }
});

test('the command line: a bad argument prints the usage and exits 2', () => {
  const r = spawnSync(process.execPath, [CLI, '--lna'], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /unknown argument: --lna\nUsage: node tools\/serve\.cjs/);
});
