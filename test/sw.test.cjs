// Service worker fetch strategy (D6): network first, only clean HTML kept as 'index.html'. Run: node --test test/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.resolve(__dirname, '../app/sw.js'), 'utf8');
const ORIGIN = 'https://app.example';

function fakeResponse({ status = 200, type = 'basic', redirected = false, contentType = 'text/html; charset=utf-8', body = '' } = {}) {
  return {
    status, type, redirected, body,
    ok: status >= 200 && status < 300,
    headers: { get: (h) => (h.toLowerCase() === 'content-type' ? contentType : null) },
    clone() { return fakeResponse({ status, type, redirected, contentType, body }); },
  };
}

// loads sw.js with stub self / caches / fetch; network(req, init) returns a response or throws (offline)
function loadSw(network, cached = {}) {
  const handlers = {};
  const puts = [];
  const fetches = [];
  const store = Object.assign({}, cached);
  const cache = {
    put: (req, res) => { puts.push(typeof req === 'string' ? req : req.url); store[typeof req === 'string' ? req : req.url] = res; return Promise.resolve(); },
  };
  const ctx = {
    URL,
    Promise,
    Response: { error: () => ({ type: 'error' }) },
    self: { addEventListener: (n, fn) => { handlers[n] = fn; }, location: { origin: ORIGIN } },
    caches: {
      open: () => Promise.resolve(cache),
      // like CacheStorage.match: { ignoreSearch } drops the ?query on both sides
      match: (req, opts) => {
        const key = typeof req === 'string' ? req : req.url;
        if (!(opts && opts.ignoreSearch)) return Promise.resolve(store[key]);
        const bare = (k) => k.split('?')[0];
        return Promise.resolve(Object.keys(store).filter((k) => bare(k) === bare(key)).map((k) => store[k])[0]);
      },
    },
    fetch: (req, init) => {
      fetches.push({ url: req.url, init });
      try { return Promise.resolve(network(req, init)); } catch (e) { return Promise.reject(e); }
    },
  };
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx);

  // dispatches a fetch event; resolves to { responded, response } after every waitUntil promise settled
  async function dispatch(req) {
    let responded = null;
    const waits = [];
    handlers.fetch({ request: req, respondWith: (p) => { responded = p; }, waitUntil: (p) => waits.push(p) });
    const response = responded ? await responded : undefined;
    await Promise.all(waits);
    return { responded: !!responded, response };
  }
  return { dispatch, puts, fetches };
}

const nav = (p) => ({ url: ORIGIN + p, method: 'GET', mode: 'navigate' });
const file = (p) => ({ url: ORIGIN + p, method: 'GET', mode: 'no-cors' });
const offline = () => { throw new TypeError('Failed to fetch'); };

test('navigation to the HTML page is stored as index.html (inside waitUntil)', async () => {
  const sw = loadSw(() => fakeResponse());
  const r = await sw.dispatch(nav('/'));
  assert.equal(r.response.status, 200);
  assert.deepEqual(sw.puts, ['index.html']);
});

test('navigation to a non-HTML file, an error, a 401 or a redirect is not stored as index.html', async () => {
  for (const res of [
    fakeResponse({ contentType: 'image/svg+xml' }),
    fakeResponse({ status: 404 }),
    fakeResponse({ status: 401 }),
    fakeResponse({ redirected: true }),
  ]) {
    const sw = loadSw(() => res);
    const r = await sw.dispatch(nav('/img/iber-logo.svg'));
    assert.equal(r.response, res);
    assert.deepEqual(sw.puts, [], JSON.stringify({ status: res.status, redirected: res.redirected }));
  }
});

test('offline navigation falls back to the cached index.html', async () => {
  const page = fakeResponse({ body: 'cached page' });
  const sw = loadSw(offline, { 'index.html': page });
  const r = await sw.dispatch(nav('/#/start'));
  assert.equal(r.response, page);
});

test('files go to the network first, bypassing the HTTP cache, and refresh the offline copy', async () => {
  const fresh = fakeResponse({ contentType: 'text/javascript', body: 'new app.js' });
  const sw = loadSw(() => fresh, { [ORIGIN + '/js/app.js']: fakeResponse({ body: 'old app.js' }) });
  const r = await sw.dispatch(file('/js/app.js'));
  assert.equal(r.response, fresh, 'a cached old app.js must not win over the network');
  assert.equal(sw.fetches[0].init.cache, 'no-cache');
  assert.deepEqual(sw.puts, [ORIGIN + '/js/app.js']);
});

test('a failed file response is passed on but never cached', async () => {
  const sw = loadSw(() => fakeResponse({ status: 401, contentType: 'text/html' }));
  const r = await sw.dispatch(file('/css/app.css'));
  assert.equal(r.response.status, 401);
  assert.deepEqual(sw.puts, []);
});

test('offline files come from the cache, missing ones give a network error', async () => {
  const css = fakeResponse({ contentType: 'text/css' });
  const sw = loadSw(offline, { [ORIGIN + '/css/app.css']: css });
  assert.equal((await sw.dispatch(file('/css/app.css'))).response, css);
  assert.equal((await sw.dispatch(file('/nope.js'))).response.type, 'error');
});

test('POST and other origins are left to the browser', async () => {
  const sw = loadSw(() => fakeResponse());
  assert.equal((await sw.dispatch({ url: ORIGIN + '/', method: 'POST', mode: 'cors' })).responded, false);
  assert.equal((await sw.dispatch({ url: 'https://fonts.example/a.css', method: 'GET', mode: 'no-cors' })).responded, false);
  assert.deepEqual(sw.fetches, []);
});

// BACKEND-3aW: /api/ answers must never reach cache.put (no-store does not stop it) nor the offline fallback
test('/api and /api/... (GET, also a navigation, with a query) are left to the browser: no fetch, no cache', async () => {
  const sw = loadSw(() => fakeResponse({ contentType: 'application/json' }));
  for (const p of ['/api', '/api/', '/api/health', '/api/csrf?x=1', '/api/a/b/c']) {
    for (const req of [file(p), nav(p)]) {
      assert.equal((await sw.dispatch(req)).responded, false, req.mode + ' ' + p);
    }
  }
  assert.deepEqual(sw.fetches, [], 'the service worker fetched nothing');
  assert.deepEqual(sw.puts, [], 'and kept nothing');
});

test('names that only look like /api stay on the normal path: /apix.js, /img/api/a.jpg, /API', async () => {
  const sw = loadSw(() => fakeResponse({ contentType: 'text/javascript' }));
  for (const p of ['/apix.js', '/img/api/a.jpg', '/api.js', '/API/x']) {
    assert.equal((await sw.dispatch(file(p))).responded, true, p);
  }
  assert.equal(sw.fetches.length, 4);
});

test('install stores every SHELL file fetched with cache "reload", never from the HTTP cache (D8)', async () => {
  const handlers = {};
  const added = [];
  let opened = null;
  let skipped = false;
  const ctx = {
    Promise,
    Request: function (url, init) { this.url = url; this.cache = init && init.cache; },
    self: { addEventListener: (n, fn) => { handlers[n] = fn; }, location: { origin: ORIGIN }, skipWaiting: () => { skipped = true; } },
    caches: { open: (name) => { opened = name; return Promise.resolve({ addAll: (reqs) => { added.push(...reqs); return Promise.resolve(); } }); } },
  };
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx);
  let wait = null;
  handlers.install({ waitUntil: (p) => { wait = p; } });
  await wait;
  assert.equal(opened, ctx.CACHE_NAME);
  assert.deepEqual(added.map((r) => r.url), [...ctx.SHELL]);
  assert.deepEqual([...new Set(added.map((r) => r.cache))], ['reload']);
  assert.ok(skipped, 'skipWaiting after the shell is stored');
});

test('offline, css/js asked as file?v=<N> are found under the plain SHELL name', async () => {
  const js = fakeResponse({ contentType: 'text/javascript' });
  const sw = loadSw(offline, { [ORIGIN + '/js/app.js']: js });
  assert.equal((await sw.dispatch(file('/js/app.js?v=3'))).response, js);
});
