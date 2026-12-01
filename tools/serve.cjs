// Minimal static server for app/ (no dependencies). A service worker needs http(s); localhost counts as secure.
// Usage: node tools/serve.cjs [port] [--lan]   (default 8080) -> http://localhost:8080/
// Listens on 127.0.0.1 only (D5): other machines in the network see nothing unless --lan is given (all interfaces).
// The Tailscale preview (tailscale serve :8443 -> http://127.0.0.1:8080) works without --lan.
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../app');
const USAGE = 'Usage: node tools/serve.cjs [port] [--lan]   (default port 8080, 127.0.0.1 only; --lan = all interfaces)';
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
};

// argv -> { port, host }; throws on anything but one port number and --lan
function parseServeArgs(argv) {
  const out = { port: 8080, host: '127.0.0.1' };
  let portSeen = false;
  for (const a of argv) {
    if (a === '--lan') out.host = '0.0.0.0';
    else if (/^\d+$/.test(a) && !portSeen && Number(a) > 0 && Number(a) < 65536) { out.port = Number(a); portSeen = true; }
    else throw new Error('unknown argument: ' + a);
  }
  return out;
}

function handle(req, res, root = ROOT) {
  let rel;
  try {
    rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch (e) {
    res.writeHead(400).end('Bad request');
    return;
  }
  // D5: a NUL byte (/a%00b) used to make fs.readFile throw at once and end the whole server
  if (rel.includes('\0')) {
    res.writeHead(400).end('Bad request');
    return;
  }
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.resolve(root, '.' + rel);
  // never serve anything outside app/
  if (file !== root && !file.startsWith(root + path.sep)) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  const notFound = () => res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Nicht gefunden');
  try {
    fs.readFile(file, (err, data) => {
      if (err) return notFound();
      res.writeHead(200, {
        'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
      });
      res.end(data);
    });
  } catch (e) {
    notFound(); // any other path fs refuses up front: an answer, never a crash
  }
}

function createServer(root = ROOT) {
  return http.createServer((req, res) => handle(req, res, root));
}

if (require.main === module) {
  let opts;
  try {
    opts = parseServeArgs(process.argv.slice(2));
  } catch (err) {
    console.error('serve: ' + err.message + '\n' + USAGE);
    process.exit(2);
  }
  createServer().listen(opts.port, opts.host, () => {
    console.log('serving app/ on http://localhost:' + opts.port + '/' +
      (opts.host === '0.0.0.0' ? ' and on every network interface (--lan)' : ' (this computer only; --lan for the network)'));
  });
}

module.exports = { parseServeArgs, createServer, handle, USAGE };
