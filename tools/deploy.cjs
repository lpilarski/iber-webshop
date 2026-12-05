// Upload app/ to the web host over FTPS (TLS required) and check the live site afterwards.
// Uses curl (built into Windows 10+), no npm dependencies. Settings and passwords: agents/deploy.env
// (outside git, see "Hosting" in README.md). Only committed files of app/ on a clean main are uploaded, and of
// those only the ones that differ from the live site or are missing there (DEPLOY-5: one FTP login per file).
// Remote files are only added or overwritten, never deleted (the host's .htaccess / password files stay) - except by
// --delete-orphans (DEPLOY-6): only names that are not in app/, after a reviewed plan, a copy of every file and never
// .htaccess*, .ftpquota or cgi-bin.
// Before an upload, a dry run or a zip, nothing is sent unless: the site still asks for the password
// (401 without login), HEAD is pushed (= origin/<branch>), and when files differ from the live site,
// CACHE_NAME in sw.js is not the live one (a forgotten version bump would leave phones on old files).
// The check (--check-only, and after an upload) also asks without login: the files named in tools/htaccess-public.txt
// (manifest + icons, for the install) answer 200, js/data.js still 401 (D41); and every file has the Cache-Control
// the lines of that file set ("private", never "public"; D44).
//
// Usage: see USAGE below. Exactly one mode flag is required; no flag, an unknown argument or --help prints
// the usage and exits 2 before anything is read or sent (D29: "--help" used to start a live FTP upload).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');
const { spawnSync } = require('node:child_process');

const REPO = path.resolve(__dirname, '..');
const APP = path.join(REPO, 'app');
const DEFAULT_ENV = path.join(REPO, 'agents', 'deploy.env');
const DEFAULT_BACKEND_ENV = path.join(REPO, 'agents', 'backend.env');
const DEFAULT_URL = 'https://app.i-ber.de/';
const PLACEHOLDER = /^wpisz-tu-/;

const USAGE = [
  'Usage: node tools/deploy.cjs <mode> [--any-branch] [--env <file>]',
  'Modes (exactly one):',
  '  --check-only    only compare the live site with app/ (nothing sent); like the check after an upload it also',
  '                  asks without login: manifest + icons (tools/htaccess-public.txt) 200, js/data.js 401,',
  '                  http:// 301 to https://; with login every file has the Cache-Control of tools/htaccess-public.txt',
  '  --zip <file>    run the checks and write app/ as a zip (LF line endings, = git blobs) for a manual',
  '                  upload in the host\'s file manager (FTP from abroad is cut, D10b); then --check-only',
  '  --zip-changed <file>  like --zip, but only the files that differ from the live site or are missing there',
  '                  (a small package; a list with sha256 next to it as <file>.sha256.txt); no such file = refused',
  '  --dry-run       run the checks and print what would be uploaded (the changed files), upload nothing',
  '  --upload        run the checks, upload the files of app/ that differ from the live site or are missing there',
  '                  over FTPS to the LIVE site (index.html last), then compare every file',
  '  --orphans       list the files on the server that are not in app/ (deleted or renamed in app/; an upload never',
  '                  deletes): every folder of app/ over ONE FTP login, read only - nothing is deleted',
  '  --delete-orphans --dry-run [--save-plan <file>] [--plan <file>]',
  '                  rehearse the deletion of the orphans: the live site must equal app/ (all files compared), the',
  '                  orphan folders are listed down to their last file, every file to delete is asked by its path',
  '                  (SIZE); prints the plan ("DELE <path>" / "RMD <folder>"), --save-plan writes it - nothing deleted',
  '  --delete-orphans --plan <file> --backup <folder>',
  '                  DELETE the orphans on the LIVE server: the same checks and a fresh list, refused when it has a line',
  '                  that is not in the plan file; every file is first downloaded to <folder> (new) with a sha256 list;',
  '                  then files deepest first, then folders; never .htaccess*, .ftpquota, cgi-bin or a name of app/;',
  '                  then the orphans are listed again (0 expected) and every file is compared, as after --upload',
  '  --target backend  (with --check-only, --dry-run or --upload) BACKEND-3aW: the PHP backend instead of app/: server/ without',
  '                  public-api/ -> iber-backend/ over the backend FTP account (agents/backend.env, closed in that folder),',
  '                  server/public-api/ -> api/ of the app folder over the app account; refused unless the live sw.js = HEAD',
  '                  (the service worker must skip /api/ first); then the live API is probed (no-store, 401, 404, 403)',
  'Options:',
  '  --any-branch    allow a branch other than main (test uploads only)',
  '  --env <file>    settings file (default agents/deploy.env)',
  '  --backend-env <file>  settings file of the backend account (default agents/backend.env; only with --target backend)',
  'No mode, an unknown argument or --help: this text, exit 2, nothing read or sent.',
].join('\n');

const MODES = ['--check-only', '--zip', '--zip-changed', '--dry-run', '--upload', '--orphans', '--delete-orphans'];
const DELETE_OPTIONS = ['--backup', '--plan', '--save-plan'];
const OPTIONS = ['--any-branch', '--env', '--target', '--backend-env', ...DELETE_OPTIONS];
const TAKES_VALUE = ['--zip', '--zip-changed', '--env', '--target', '--backend-env', ...DELETE_OPTIONS];
const BACKEND_MODES = ['check-only', 'dry-run', 'upload'];

// argv -> { help } or { mode: 'check-only' | 'zip' | 'zip-changed' | 'dry-run' | 'upload' | 'orphans' | 'delete-orphans', zip,
// env, anyBranch, dryRun, backup, plan, savePlan, target: 'app' | 'backend', backendEnv }; throws on an unknown or repeated argument, a missing value, no mode or
// two modes. DEPLOY-6: --dry-run next to --delete-orphans is its rehearsal (mode 'delete-orphans', dryRun); the real
// deletion needs --plan (the reviewed plan of a dry run) and --backup (a new folder for the copies)
function parseArgs(argv) {
  const out = { help: false, mode: '', zip: null, env: DEFAULT_ENV, anyBranch: false, dryRun: false, backup: null, plan: null, savePlan: null, target: 'app', backendEnv: DEFAULT_BACKEND_ENV };
  const seen = new Set();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') { out.help = true; continue; }
    if (!MODES.includes(a) && !OPTIONS.includes(a)) throw new Error('unknown argument: ' + a);
    if (seen.has(a)) throw new Error(a + ' given twice');
    seen.add(a);
    if (TAKES_VALUE.includes(a)) {
      const v = argv[++i];
      if (!v || v.startsWith('-')) throw new Error(a + ' needs a file name');
      if (a === '--zip' || a === '--zip-changed') out.zip = v;
      else if (a === '--env') out.env = path.resolve(v);
      else if (a === '--backend-env') out.backendEnv = path.resolve(v);
      else if (a === '--target') {
        if (v !== 'app' && v !== 'backend') throw new Error('--target must be app or backend');
        out.target = v;
      }
      else out[{ '--backup': 'backup', '--plan': 'plan', '--save-plan': 'savePlan' }[a]] = path.resolve(v);
    }
    if (a === '--any-branch') out.anyBranch = true;
    if (MODES.includes(a)) {
      const pair = [out.mode, a.slice(2)].sort().join(' ');
      if (pair === 'delete-orphans dry-run') { out.mode = 'delete-orphans'; out.dryRun = true; }
      else if (out.mode) throw new Error('only one mode: --' + out.mode + ' and ' + a);
      else out.mode = a.slice(2);
    }
  }
  if (out.help) return out;
  if (!out.mode) throw new Error('no mode given - one of ' + MODES.join(', '));
  const given = DELETE_OPTIONS.filter((o) => seen.has(o));
  if (out.mode !== 'delete-orphans' && given.length) throw new Error(given[0] + ' only with --delete-orphans');
  if (out.target === 'backend' && !BACKEND_MODES.includes(out.mode)) throw new Error('--target backend works with ' + BACKEND_MODES.map((m) => '--' + m).join(', ') + ' only');
  if (out.target !== 'backend' && seen.has('--backend-env')) throw new Error('--backend-env only with --target backend');
  if (out.mode === 'delete-orphans') {
    if (out.dryRun && out.backup) throw new Error('--backup only for the real deletion (without --dry-run)');
    if (!out.dryRun && out.savePlan) throw new Error('--save-plan only with --dry-run');
    if (!out.dryRun && (!out.plan || !out.backup)) {
      throw new Error('--delete-orphans deletes on the live server: it needs --plan <file> (from --dry-run --save-plan) and --backup <new folder>' +
        ' - or add --dry-run to rehearse');
    }
  }
  return out;
}

// KEY=value lines; '#' starts a comment line; values are taken literally (no quotes, no escapes)
function parseEnv(text) {
  const env = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) throw new Error('deploy.env: line without KEY=value: ' + line.slice(0, 20));
    env[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
  }
  return env;
}

// checks the settings and fills defaults; throws with the list of what is missing
function settings(env) {
  const missing = ['FTP_HOST', 'FTP_USER', 'FTP_PASS'].filter((k) => !env[k] || PLACEHOLDER.test(env[k]));
  if (missing.length) throw new Error('deploy.env: fill in ' + missing.join(', '));
  if (!/^[A-Za-z0-9.-]+$/.test(env.FTP_HOST)) throw new Error('deploy.env: FTP_HOST must be a host name only');
  const appUser = env.APP_USER && !PLACEHOLDER.test(env.APP_USER) ? env.APP_USER : '';
  const appPass = env.APP_PASS && !PLACEHOLDER.test(env.APP_PASS) ? env.APP_PASS : '';
  let url = env.APP_URL || DEFAULT_URL;
  if (!/^https:\/\//.test(url)) throw new Error('deploy.env: APP_URL must start with https://');
  if (!url.endsWith('/')) url += '/';
  let dir = (env.FTP_DIR || '/').replace(/\\/g, '/');
  if (!dir.startsWith('/')) dir = '/' + dir;
  if (!dir.endsWith('/')) dir += '/';
  return { host: env.FTP_HOST, user: env.FTP_USER, pass: env.FTP_PASS, dir, url, appUser, appPass };
}

// upload order: everything else first, then sw.js, index.html last - a visitor never gets a new page before its files
function uploadOrder(files) {
  const rank = (f) => (f === 'index.html' ? 2 : f === 'sw.js' ? 1 : 0);
  return files.slice().sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

function encodePath(rel) {
  return rel.split('/').map(encodeURIComponent).join('/');
}

// cfg.dir starts and ends with '/' and is relative to the FTP login folder (curl: ftp://host/a = <login dir>/a)
function ftpUrl(cfg, rel) {
  return 'ftp://' + cfg.host + encodePath(cfg.dir) + encodePath(rel);
}

// one curl config line (curl -K): key = "value" with \ and " escaped. DEPLOY-6: a value with a control character
// (a new line would start another option) is refused - names from a server listing go into these lines
function configLine(key, value) {
  if (/[\u0000-\u001f\u007f]/.test(value)) throw new Error('curl config ' + key + ': control character in ' + JSON.stringify(value));
  return key + ' = "' + value.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}

// curl config line for the login, read from stdin (-K -) so the password never shows in the process list
function curlUserConfig(user, pass) {
  return configLine('user', user + ':' + pass) + '\n';
}

// opts.input: text for stdin; opts.env: extra environment variables (GIT_INDEX_FILE for the small zip)
function git(args, opts = {}) {
  const env = opts.env ? { ...process.env, ...opts.env } : process.env;
  const r = spawnSync('git', args, { cwd: REPO, encoding: 'utf8', input: opts.input, env });
  if (r.status !== 0) throw new Error('git ' + args.join(' ') + ': ' + (r.stderr || '').trim());
  return r.stdout.trim();
}

// committed files of app/ at rev: Map rel (to app/, '/' separators) -> blob id. D23a: the live site is compared with
// these blobs, never with the files on disk - a step started in the same tree during a check (FARBEN-1 during
// TABELKA-1W) used to show false "differs" lines
function treeBlobs(rev, dir) {
  const blobs = new Map();
  for (const rec of git(['ls-tree', '-r', '-z', rev, '--', dir + '/']).split('\0')) {
    const m = /^\d+ blob ([0-9a-f]+)\t(.+)$/.exec(rec);
    if (m && m[2].startsWith(dir + '/')) blobs.set(m[2].slice(dir.length + 1), m[1]);
  }
  if (!blobs.size) throw new Error('no committed files in ' + dir + '/ at ' + rev);
  return blobs;
}
function headBlobs(rev) {
  return treeBlobs(rev, 'app');
}

// git's id of a blob with this content ("blob <size>\0<bytes>"; sha1, or sha256 in a repo with 64-digit ids)
function gitBlobId(buf, algo = 'sha1') {
  return crypto.createHash(algo).update('blob ' + buf.length + '\0').update(buf).digest('hex');
}

// the text of a committed file of app/ at rev (sw.js for its CACHE_NAME)
function headText(rev, rel) {
  return git(['show', rev + ':app/' + rel]);
}

// why this branch may not deploy ('' = it may); 'HEAD' is git's name for a detached HEAD (D14c: it used to be compared
// with origin/HEAD, i.e. origin/main, under the confusing name "origin/HEAD")
function branchProblem(branch, anyBranch) {
  if (branch === 'HEAD') return 'detached HEAD (no branch checked out): switch to a branch first - deploy compares HEAD with origin/<branch>';
  if (branch !== 'main' && !anyBranch) return 'on branch ' + branch + ': deploy only from main (or --any-branch)';
  return '';
}

function checkRepo(anyBranch, dirs = ['app']) {
  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']);
  const problem = branchProblem(branch, anyBranch);
  if (problem) throw new Error(problem);
  for (const dir of dirs) if (git(['status', '--porcelain', '--', dir])) throw new Error(dir + '/ has uncommitted changes - commit first');
  return { branch, sha: git(['rev-parse', '--short', 'HEAD']), head: git(['rev-parse', 'HEAD']) };
}

// full sha of origin/<branch> after a fresh fetch ('' when the branch is not on origin)
function pushedHead(branch) {
  git(['fetch', '--quiet', 'origin']);
  const r = spawnSync('git', ['rev-parse', '--verify', '--quiet', 'refs/remotes/origin/' + branch], { cwd: REPO, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : '';
}

// CACHE_NAME from the text of sw.js ('' when there is none)
function cacheName(swText) {
  const m = /\bCACHE_NAME = '(iber-shell-v\d+)'/.exec(swText || '');
  return m ? m[1] : '';
}

// reasons to send nothing (D9); s = { url, anonStatus, appLogin, unreadable, branch, head, pushed, changed, localName, liveName }
// unreadable = live files answering neither 200 nor 404 (e.g. 401 = wrong APP_PASS): the comparison means nothing then
function refusals(s) {
  const out = [];
  if (s.anonStatus !== 401) out.push('without login ' + s.url + ' answers ' + s.anonStatus + ', expected 401 - password protection is off');
  if (!s.appLogin) out.push('APP_USER / APP_PASS not set - cannot compare with the live site');
  for (const u of s.unreadable) out.push('live ' + u + ' - cannot compare with the live site');
  if (!s.pushed) out.push('origin/' + s.branch + ' does not exist - push first');
  else if (s.pushed !== s.head) out.push('HEAD ' + s.head.slice(0, 7) + ' is not origin/' + s.branch + ' ' + s.pushed.slice(0, 7) + ' - push (or pull) first');
  const n = /(\d+)$/.exec(s.localName || '');
  const live = /(\d+)$/.exec(s.liveName || '');
  if (!n) out.push('no CACHE_NAME in app/sw.js');
  else if (live && Number(n[1]) < Number(live[1])) {
    // D14a: an older version (old branch, a revert) would take phones back to old files under a known cache name
    out.push('CACHE_NAME ' + s.localName + ' is older than the live ' + s.liveName + ' - deploy only a newer version');
  } else if (s.changed.length && s.localName === s.liveName) {
    out.push(s.changed.length + ' file(s) differ from the live site, but CACHE_NAME is still ' + s.localName +
      ' - bump it and ?v=' + n[1] + ' in index.html');
  }
  return out;
}

// true when file lies inside dir (both absolute); D14b: Windows paths ignore case (c:\... = C:\...), so compare them lower-case
function isInside(file, dir, platform = process.platform) {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const fold = (s) => (platform === 'win32' ? s.toLowerCase() : s);
  return fold(p.resolve(file)).startsWith(fold(p.resolve(dir)) + p.sep);
}

// DEPLOY-4: a git tree with only these files of app/ at rev (paths relative to app/), built in a temporary index
// file (GIT_INDEX_FILE) - the repo's own index and working tree are never touched. The paths go through stdin, so
// any number of files fits (a command line would not). The temporary index is removed by its name.
function subsetTree(rev, rels) {
  const want = new Set(rels);
  const records = [];
  for (const rec of git(['ls-tree', '-r', '-z', rev, '--', 'app/']).split('\0')) {
    const m = /^(\d+) blob ([0-9a-f]+)\tapp\/(.+)$/.exec(rec);
    if (m && want.delete(m[3])) records.push(m[1] + ' ' + m[2] + '\t' + m[3]);
  }
  if (want.size) throw new Error('not committed in app/ at ' + rev + ': ' + [...want].join(', '));
  const index = path.join(os.tmpdir(), 'deploy-zip-index-' + process.pid + '-' + Date.now());
  try {
    const env = { GIT_INDEX_FILE: index };
    git(['update-index', '-z', '--add', '--index-info'], { env, input: records.join('\0') + '\0' });
    return git(['write-tree'], { env });
  } finally {
    if (fs.existsSync(index)) fs.unlinkSync(index);
  }
}

// sha256 of each committed file (rel -> hex), read from its blob at rev
function blobSha256(rev, rels) {
  return rels.map((rel) => {
    const r = spawnSync('git', ['cat-file', 'blob', rev + ':app/' + rel], { cwd: REPO, maxBuffer: 1 << 30 });
    if (r.status !== 0) throw new Error('git cat-file ' + rel + ': ' + String(r.stderr).trim());
    return crypto.createHash('sha256').update(r.stdout).digest('hex') + '  ' + rel;
  });
}

// writes the committed app/ of HEAD as a zip; no CRLF conversion, so every file equals its git blob.
// only (DEPLOY-4, --zip-changed): just these files (paths relative to app/) at rev, and a list
// "<sha256>  <path>" next to the zip as <zip>.sha256.txt (sha256sum -c format)
function writeZip(out, only = null, rev = 'HEAD') {
  const flag = only ? '--zip-changed' : '--zip';
  const abs = path.resolve(out);
  if (!/\.zip$/i.test(abs)) throw new Error(flag + ': the file name must end with .zip');
  if (fs.existsSync(abs)) throw new Error(flag + ': ' + abs + ' already exists - pick a new name');
  if (isInside(abs, APP)) throw new Error(flag + ': not inside app/');
  if (!only) {
    git(['-c', 'core.autocrlf=false', '-c', 'core.eol=lf', 'archive', '--format=zip', '-o', abs, rev + ':app']);
    return abs;
  }
  if (!only.length) throw new Error(flag + ': no files to pack');
  const list = abs + '.sha256.txt';
  if (fs.existsSync(list)) throw new Error(flag + ': ' + list + ' already exists - pick a new name');
  const tree = subsetTree(rev, only);
  git(['-c', 'core.autocrlf=false', '-c', 'core.eol=lf', 'archive', '--format=zip', '-o', abs, tree]);
  fs.writeFileSync(list, blobSha256(rev, only).join('\n') + '\n');
  return abs;
}

// DEPLOY-4: the small package from the files that differ from the live site (changedFiles: different or missing
// there); nothing changed = refused, no zip written. Returns { refused } or { abs, only } (only in upload order).
function packChanged(changed, out, rev) {
  if (!changed.length) return { refused: 'no file differs from the live site - an empty package makes no sense' };
  const only = uploadOrder(changed);
  return { abs: writeZip(out, only, rev), only };
}

function upload(cfg, rel) {
  putFile(cfg, rel, path.join(APP, rel));
}

function putFile(cfg, rel, localFile) {
  const r = spawnSync('curl', [
    '--silent', '--show-error', '--ssl-reqd', '--ftp-create-dirs', '--max-time', '120',
    '-K', '-', '-T', localFile, ftpUrl(cfg, rel),
  ], { input: curlUserConfig(cfg.user, cfg.pass), encoding: 'utf8' });
  if (r.error) throw new Error('curl not found: ' + r.error.message);
  if (r.status !== 0) throw new Error('upload ' + rel + ' failed (curl ' + r.status + '): ' + (r.stderr || '').trim());
}

// D9d: the names in each folder of app/ on the server, Map folder ('' or 'img/') -> names. ONE curl run with one URL per
// folder: curl keeps the FTP connection for the URLs of one run, so this is one login (IP blacklist after many, D10b).
// --list-only = NLST: names only, a subfolder is listed by its name. Each listing goes to its own file in a temporary
// folder, removed by name afterwards (never recursively).
function listFolders(cfg, folders) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-list-'));
  const out = folders.map((f, i) => path.join(tmp, i + '.txt'));
  try {
    const args = ['--silent', '--show-error', '--ssl-reqd', '--max-time', '300', ...MANY_URLS, '--list-only', '-K', '-'];
    folders.forEach((f, i) => args.push('-o', out[i], ftpUrl(cfg, f)));
    const r = spawnSync('curl', args, { input: curlUserConfig(cfg.user, cfg.pass), encoding: 'utf8' });
    if (r.error) throw new Error('curl not found: ' + r.error.message);
    if (r.status !== 0) throw new Error('FTP listing failed (curl ' + r.status + '): ' + (r.stderr || '').trim());
    return new Map(folders.map((f, i) => [f, fs.readFileSync(out[i], 'utf8').split(/\r?\n/).filter(Boolean)]));
  } finally {
    for (const f of out) if (fs.existsSync(f)) fs.unlinkSync(f);
    fs.rmdirSync(tmp);
  }
}

// every folder of the app files ('' = the app folder itself, then 'css/', 'img/', 'img/icons/' ...), sorted
function appFolders(files) {
  const dirs = new Set(['']);
  for (const rel of files) {
    const parts = rel.split('/').slice(0, -1);
    for (let i = 1; i <= parts.length; i++) dirs.add(parts.slice(0, i).join('/') + '/');
  }
  return [...dirs].sort();
}

// server files that are not app files: the password / public lines (.htaccess and its copies), the FTP quota file and
// the host's own cgi-bin folder (made by DirectAdmin with the subdomain)
const SERVER_ONLY = /^(\.|\.\.|\.htaccess.*|\.ftpquota|cgi-bin)$/;

// BACKEND-3aW: the folder api/ of the app folder on the server belongs to the backend (server/public-api/ is uploaded there by
// --target backend), so it is never an orphan of app/ and app/ itself may not have a file inside it
const BACKEND_API_DIR = 'api';

// names listed on the server that are neither an app file nor an app folder (a name in a folder that is not in app/
// at all is not listed: only folders of app/ are asked)
function orphans(listing, files) {
  const known = new Set(files);
  const folders = new Set(appFolders(files));
  const out = [];
  for (const [dir, names] of listing) {
    for (const listed of names) {
      const name = listed.replace(/^.*\//, ''); // some servers answer NLST with the folder in front
      const rel = dir + name;
      if (SERVER_ONLY.test(name) || known.has(rel) || folders.has(rel + '/') || rel === BACKEND_API_DIR) continue;
      out.push(rel);
    }
  }
  return out.sort();
}

// ---- DEPLOY-6: --delete-orphans ----

// one curl run over ONE FTP login (curl keeps the connection for every URL of a run): the login and the lines (url /
// output / quote ...) go through stdin (-K -), so neither the password nor hundreds of paths reach the command line
function curlRun(cfg, args, lines) {
  const input = curlUserConfig(cfg.user, cfg.pass) + lines.map((l) => l + '\n').join('');
  const r = spawnSync('curl', ['--silent', '--show-error', '--ssl-reqd', ...args, '-K', '-'], { input, encoding: 'utf8' });
  if (r.error) throw new Error('curl not found: ' + r.error.message);
  return r;
}

// for a run with many URLs: curl's exit code is otherwise that of the LAST transfer only, so a failed one in the middle
// passed unseen (the backup rehearsal of DEPLOY-6: 1 of 417 copies missing, exit 0) - --fail-early makes any failure the
// exit code; a dropped transfer is tried again (--retry-all-errors: also errors curl does not call transient; a partly
// written output file is cleared before the next attempt)
const MANY_URLS = ['--fail-early', '--retry', '3', '--retry-delay', '2', '--retry-all-errors'];

// MLSD answer -> [{ name, type, size }]: "fact=value;...; name" (RFC 3659), type lower case ('file', 'dir' or another
// one such as a link), size a number or null; '.' and '..' (cdir / pdir) are left out. A line without facts = error.
function parseMlsd(text) {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    const m = /^((?:[^;= ]+=[^;]*;)+) (.+)$/.exec(line);
    if (!m) throw new Error('MLSD line not understood: ' + JSON.stringify(line.slice(0, 80)));
    const facts = {};
    for (const f of m[1].split(';').filter(Boolean)) facts[f.slice(0, f.indexOf('=')).toLowerCase()] = f.slice(f.indexOf('=') + 1);
    const type = (facts.type || '').toLowerCase();
    if (type === 'cdir' || type === 'pdir') continue;
    out.push({ name: m[2], type, size: /^\d+$/.test(facts.size || '') ? Number(facts.size) : null });
  }
  return out;
}

// the entries of each folder (rel, '' or ending with '/') over ONE FTP login: Map folder -> parseMlsd entries. MLSD
// tells files from folders (NLST does not). Each listing goes to its own file in a temporary folder, removed by name.
function listTyped(cfg, folders) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-mlsd-'));
  const out = folders.map((f, i) => path.join(tmp, i + '.txt'));
  try {
    const lines = [];
    folders.forEach((f, i) => lines.push(configLine('url', ftpUrl(cfg, f)), configLine('output', out[i])));
    const r = curlRun(cfg, ['--max-time', '300', ...MANY_URLS, '-X', 'MLSD'], lines);
    if (r.status !== 0) throw new Error('FTP listing (MLSD) failed (curl ' + r.status + '): ' + (r.stderr || '').trim());
    return new Map(folders.map((f, i) => [f, parseMlsd(fs.existsSync(out[i]) ? fs.readFileSync(out[i], 'utf8') : '')]));
  } finally {
    for (const f of out) if (fs.existsSync(f)) fs.unlinkSync(f);
    fs.rmdirSync(tmp);
  }
}

// quote commands (DELE / RMD / SIZE ...) in ONE FTP session; curl sends them right after the login (before any CWD),
// so paths are relative to the login folder, and it stops at the first one the server refuses (exit 21) - the
// commands after it are not sent. The transfer itself is the name list of the app folder, dropped.
function ftpQuote(cfg, commands) {
  const tmp = path.join(os.tmpdir(), 'deploy-quote-' + process.pid + '-' + Date.now() + '.txt');
  try {
    const lines = commands.map((c) => configLine('quote', c));
    lines.push(configLine('url', ftpUrl(cfg, '')), configLine('output', tmp));
    const r = curlRun(cfg, ['--max-time', '600', '--list-only'], lines);
    if (r.status !== 0) {
      throw new Error('FTP commands stopped (curl ' + r.status + '): ' + (r.stderr || '').trim() +
        ' - the server refused one of them; the ones after it were not sent');
    }
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
  }
}

// downloads each file of the plan to <dir>/files/<rel> over ONE FTP login (binary, folders made by curl)
function fetchFiles(cfg, rels, dir) {
  if (!rels.length) return;
  const lines = [];
  for (const rel of rels) lines.push(configLine('url', ftpUrl(cfg, rel)), configLine('output', backupPath(dir, rel)));
  const r = curlRun(cfg, ['--max-time', '600', ...MANY_URLS, '--create-dirs'], lines);
  if (r.status !== 0) throw new Error('backup download failed (curl ' + r.status + '): ' + (r.stderr || '').trim() + ' - nothing deleted');
}
// D46: a server name that would not stay one plain file name in a copy on Windows: "\" and "/" style escapes, ":" (an NTFS
// stream), reserved characters, "." / "..", a trailing dot or space (Windows drops it, so two names collide)
// D47: a Windows device name (CON, PRN, AUX, NUL, COM1-9, LPT1-9), also with an extension ("con.txt"), is no file name there
const UNSAFE_NAME = /[\\:"<>|?*]|^\.\.?$|[. ]$|^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\..*)?$/i;
function unsafeName(rel) {
  return rel.split('/').some((part) => UNSAFE_NAME.test(part));
}
// where the copy of rel goes; throws when that is not inside <dir>/files (a name that walks out of the backup folder)
function backupPath(dir, rel) {
  const p = path.join(dir, 'files', ...rel.split('/'));
  if (unsafeName(rel) || !isInside(p, path.join(dir, 'files'))) throw new Error('backup path for ' + JSON.stringify(rel) + ' is not a plain file inside ' + dir + ' - nothing written');
  return p;
}

// how deep the orphan folders may go (a loop of links or a runaway tree stops here)
const MAX_DEPTH = 12;

// what --delete-orphans would delete: level0 = listTyped of every folder of app/, listMore(folders) = listTyped of more
// folders (one FTP login per level). An orphan folder is listed down to its last file; it is deleted only when all of it
// can be. Returns { files: [{ rel, size }], dirs: [rel], refused: [why] } - refused non-empty = delete nothing.
function orphanPlan(level0, files, listMore) {
  const known = new Set(files);
  const appDirs = new Set(appFolders(files));
  const plan = { files: [], dirs: [], refused: [] };
  const typed = new Map();
  for (const [dir, entries] of level0) for (const e of entries) typed.set(dir + e.name, e);
  let queue = [];
  const take = (rel, e) => {
    if (unsafeName(rel)) {
      plan.refused.push(JSON.stringify(rel) + ': a name that cannot be copied as a plain file on this machine (\\ : " < > | ? *, "..", a trailing dot or space, a device name such as CON or NUL) - not deleted');
      return; // not planned and a folder is not listed deeper
    }
    if (e.type === 'file') {
      if (e.size === null) plan.refused.push(rel + ': no size in the listing - the backup could not be checked');
      plan.files.push({ rel, size: e.size });
    } else if (e.type === 'dir') {
      plan.dirs.push(rel);
      queue.push(rel + '/');
    } else plan.refused.push(rel + ': type "' + e.type + '" (neither a file nor a folder, e.g. a link) - not deleted');
  };
  const names = new Map([...level0].map(([dir, entries]) => [dir, entries.map((e) => e.name)]));
  for (const rel of orphans(names, files)) take(rel, typed.get(rel));
  for (let depth = 1; queue.length; depth++) {
    if (depth > MAX_DEPTH) {
      plan.refused.push('orphan folders deeper than ' + MAX_DEPTH + ' levels: ' + queue.join(', '));
      break;
    }
    const listing = listMore(queue);
    queue = [];
    for (const [dir, entries] of listing) {
      for (const e of entries) {
        if (SERVER_ONLY.test(e.name)) plan.refused.push(dir + e.name + ': a server file (.htaccess*, .ftpquota, cgi-bin) inside an orphan folder - not deleted');
        else take(dir + e.name, e);
      }
    }
  }
  plan.files.sort((a, b) => a.rel.localeCompare(b.rel));
  plan.dirs.sort();
  // D47: NTFS does not tell "A.jpg" from "a.jpg" (nor a file "x" from a folder "X/"), so two such paths would share ONE copy
  // and the size check could pass both; refuse the whole plan, nothing is deleted
  const seen = new Map();
  for (const rel of [...plan.files.map((f) => f.rel), ...plan.dirs]) {
    const key = rel.toLowerCase();
    if (seen.has(key)) plan.refused.push(JSON.stringify(seen.get(key)) + ' and ' + JSON.stringify(rel) + ': names that differ only in letter case - one copy on Windows would hold both - not deleted');
    else seen.set(key, rel);
  }
  // the last guard, whatever a listing said: nothing of app/, no server file at any depth, no odd path
  for (const rel of [...plan.files.map((f) => f.rel), ...plan.dirs]) {
    const parts = rel.split('/');
    if (known.has(rel) || appDirs.has(rel + '/') || parts[0] === BACKEND_API_DIR || parts.some((p) => !p || SERVER_ONLY.test(p)) || /[\u0000-\u001f\u007f]/.test(rel) || unsafeName(rel)) {
      throw new Error('internal: the plan would delete ' + JSON.stringify(rel) + ' - stopped, nothing deleted');
    }
  }
  return plan;
}

// the plan as FTP commands: every file first (deepest first), then the folders (deepest first, each one empty by then).
// base = the app folder relative to the login folder (cfg.dir without its leading '/'); base '' = the plan file's lines.
function deleteCommands(plan, base = '') {
  const deepFirst = (a, b) => b.split('/').length - a.split('/').length || a.localeCompare(b);
  return [
    ...plan.files.map((f) => f.rel).sort(deepFirst).map((rel) => 'DELE ' + base + rel),
    ...plan.dirs.slice().sort(deepFirst).map((rel) => 'RMD ' + base + rel),
  ];
}

// a plan file (--save-plan of a dry run): one "DELE <path>" / "RMD <folder>" per line
function readPlan(file) {
  if (!fs.existsSync(file)) throw new Error('--plan: ' + file + ' does not exist (write it with --delete-orphans --dry-run --save-plan)');
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
  for (const l of lines) if (!/^(DELE|RMD) \S/.test(l)) throw new Error('--plan: line not understood: ' + JSON.stringify(l.slice(0, 80)));
  return new Set(lines);
}

// copies that do not match the listing (missing, another size); the sha256 list "<sha256>  <rel>" is written next to them
function checkBackup(plan, dir) {
  const problems = [];
  const sums = [];
  for (const f of plan.files) {
    const p = backupPath(dir, f.rel);
    if (!fs.existsSync(p)) { problems.push(f.rel + ': no copy in ' + dir); continue; }
    const buf = fs.readFileSync(p);
    if (buf.length !== f.size) problems.push(f.rel + ': copy has ' + buf.length + ' bytes, the server listed ' + f.size);
    sums.push(crypto.createHash('sha256').update(buf).digest('hex') + '  ' + f.rel);
  }
  fs.writeFileSync(path.join(dir, 'sha256.txt'), sums.join('\n') + (sums.length ? '\n' : ''));
  return problems;
}

// network retries for each live request (D34: one dropped HTTPS connection used to end a 10-minute run of ~2900 files)
// D35: each attempt (answer and body) has timeoutMs, so a hung connection becomes a network error that is retried
const NET = { fetch: (...a) => fetch(...a), tries: 3, pauseMs: 2000, timeoutMs: 60000 };

// what main() reads from git and the network and how it sends a file; the tests swap these for fakes
// (DEPLOY-5: a run of main without git fetch, curl or the live site)
const IO = { net: NET, send: upload, sendBytes, list: listFolders, listTyped, quote: ftpQuote, fetchFiles, checkRepo, pushedHead, headBlobs, treeBlobs, readBlob: blobBytes };

// errors worth another attempt: the time limit, fetch's network failures ("fetch failed", "terminated") and any error
// while reading the body; anything else thrown by fetch (e.g. "Failed to parse URL") is not retried
function isNetworkError(err, phase) {
  if (err && err.name === 'TimeoutError') return true;
  if (phase === 'body') return true;
  return err instanceof TypeError && (err.message === 'fetch failed' || err.message === 'terminated');
}

// one request with its body read: a network error (see isNetworkError) is tried again up to net.tries times in all;
// any HTTP status is an answer and is returned as is, never retried. The final error names the file, the attempts
// and the last network error; an error that is not a network error stops at once and names the file.
async function fetchOnce(url, opts, label, net) {
  for (let attempt = 1; ; attempt++) {
    let phase = 'fetch';
    try {
      const res = await net.fetch(url, { ...opts, signal: AbortSignal.timeout(net.timeoutMs) });
      phase = 'body';
      const headers = res.headers || new Headers();
      return { status: res.status, headers, body: res.status === 200 ? Buffer.from(await res.arrayBuffer()) : null };
    } catch (err) {
      const why = err && err.name === 'TimeoutError' ? 'no answer within ' + net.timeoutMs + ' ms'
        : err.cause && err.cause.message ? err.message + ' (' + err.cause.message + ')' : err.message;
      if (!isNetworkError(err, phase)) throw new Error(label + ': ' + why);
      if (attempt >= net.tries) throw new Error(label + ': network error after ' + attempt + ' attempt(s): ' + why);
      console.error('deploy: ' + label + ': ' + why + ' - retry ' + attempt + '/' + (net.tries - 1));
      await new Promise((r) => setTimeout(r, net.pauseMs));
    }
  }
}

// the live site: status without login, and (with the app login) each file's status and body
async function fetchLive(cfg, files, net = NET) {
  const anon = await fetchOnce(cfg.url, { redirect: 'manual' }, cfg.url + ' (without login)', net);
  const live = { anonStatus: anon.status, entries: [] };
  if (!cfg.appUser) return live;
  const auth = 'Basic ' + Buffer.from(cfg.appUser + ':' + cfg.appPass).toString('base64');
  for (const rel of files) {
    const res = await fetchOnce(cfg.url + encodePath(rel), { headers: { Authorization: auth } }, rel, net);
    live.entries.push({ rel, status: res.status, body: res.body, cacheControl: res.headers.get('cache-control') || '' });
  }
  return live;
}

// files whose live copy is missing or differs from its committed blob (blobs = headBlobs(); the disk is never read, D23a)
function changedFiles(entries, blobs) {
  const same = (e) => {
    const id = blobs.get(e.rel);
    return !!(e.body && id && gitBlobId(e.body, id.length === 64 ? 'sha256' : 'sha1') === id);
  };
  return entries.filter((e) => !same(e)).map((e) => e.rel);
}

// compares every app file on the live site with its committed blob; also checks that the password prompt is on
// and (D41, needs no login, so also without APP_USER) which files open without it
async function checkLive(cfg, files, blobs, net = NET) {
  const problems = [];
  const live = await fetchLive(cfg, files, net);
  if (cfg.appUser) {
    if (live.anonStatus !== 401) problems.push('without login ' + cfg.url + ' answers ' + live.anonStatus + ', expected 401 (password)');
    for (const e of live.entries) {
      if (e.status !== 200) problems.push(e.rel + ': HTTP ' + e.status);
      else if (changedFiles([e], blobs).length) problems.push(e.rel + ': live file differs from app/');
    }
    // D10d / D44: the host sent files with prices "public" (a shared cache may keep them) and the parent site appended
    // ",public"; every file must have the Cache-Control of the .htaccess lines (tools/htaccess-public.txt)
    problems.push(...cacheProblems(live.entries));
  } else {
    problems.push('APP_USER / APP_PASS not set - live files not compared');
  }
  problems.push(...await checkPublic(cfg, files, net));
  problems.push(...await checkHttpRedirect(cfg, net));
  return problems;
}

// D10a: http:// must answer 301 to the https address before any password prompt (a login over http goes unencrypted).
// Only an https site can be checked (the tests' local http servers have no http -> https pair).
function httpUrl(cfg) {
  return cfg.url.replace(/^https:/, 'http:');
}
async function checkHttpRedirect(cfg, net = NET) {
  if (!/^https:/.test(cfg.url)) return [];
  const res = await fetchOnce(httpUrl(cfg), { redirect: 'manual' }, httpUrl(cfg) + ' (without login)', net);
  const to = res.headers.get('location') || '';
  if (res.status === 301 && to === cfg.url) return [];
  return [httpUrl(cfg) + ' answers ' + res.status + (to ? ' -> ' + to : '') + ', expected 301 -> ' + cfg.url +
    ' (tools/htaccess-public.txt, D10a: a login over http goes unencrypted)'];
}

const PUBLIC_LIST = path.join(__dirname, 'htaccess-public.txt');
const readPublicList = () => fs.readFileSync(PUBLIC_LIST, 'utf8');

// the <FilesMatch "..."> blocks of tools/htaccess-public.txt in file order: [{ pattern, lines }] (lines trimmed, '#' lines
// left out); a block inside a block or one without its end is an error (the file would not mean what the check reads)
function filesMatchBlocks(text) {
  const blocks = [];
  let cur = null;
  for (const raw of text.split(/\r?\n/)) {
    if (raw.startsWith('#')) continue;
    const open = /^<FilesMatch "([^"]+)">\s*$/.exec(raw);
    if (open) {
      if (cur) throw new Error('<FilesMatch> inside <FilesMatch> in ' + path.basename(PUBLIC_LIST));
      cur = { pattern: new RegExp(open[1]), lines: [] };
      blocks.push(cur);
    } else if (/^<\/FilesMatch>\s*$/.test(raw)) {
      if (!cur) throw new Error('</FilesMatch> without <FilesMatch> in ' + path.basename(PUBLIC_LIST));
      cur = null;
    } else if (cur) cur.lines.push(raw.trim());
  }
  if (cur) throw new Error('<FilesMatch> without </FilesMatch> in ' + path.basename(PUBLIC_LIST));
  return blocks;
}

// D41: the name pattern of the FilesMatch block with "Satisfy Any" (the lines on the server that let the manifest and
// the icons open without the password); FilesMatch tests the file name only, so the pattern is tested on the base name
function publicPattern(text = readPublicList()) {
  const block = filesMatchBlocks(text).find((b) => b.lines.includes('Satisfy Any'));
  if (!block) throw new Error('no <FilesMatch "..."> line in ' + path.basename(PUBLIC_LIST) + ' with "Satisfy Any" under it');
  return block.pattern;
}

// D44: the Cache-Control the server sets, from the "Header always set Cache-Control" lines of tools/htaccess-public.txt:
// { fallback, rules: [{ pattern, value }] } - fallback = the line outside any FilesMatch, rules = the lines inside one, in
// file order (a later block wins, as on the server). Every value must say "private" and never "public" (prices).
function cacheRules(text = readPublicList()) {
  const HEADER = /^Header always set Cache-Control "([^"]*)"$/;
  const name = path.basename(PUBLIC_LIST);
  const blocks = filesMatchBlocks(text); // first: refuses nested / unclosed blocks, so depth below is 0 or 1
  const fallbacks = [];
  let depth = 0;
  for (const raw of text.split(/\r?\n/)) {
    if (raw.startsWith('#')) continue;
    if (/^<FilesMatch /.test(raw)) depth++;
    else if (/^<\/FilesMatch>/.test(raw)) depth--;
    else if (!depth && HEADER.test(raw.trim())) fallbacks.push(HEADER.exec(raw.trim())[1]);
  }
  if (fallbacks.length !== 1) throw new Error(name + ': ' + fallbacks.length + ' "Header always set Cache-Control" line(s) outside FilesMatch, expected 1');
  const rules = [];
  for (const b of blocks) {
    for (const line of b.lines) {
      const m = HEADER.exec(line);
      if (m) rules.push({ pattern: b.pattern, value: m[1] });
    }
  }
  for (const value of [fallbacks[0], ...rules.map((r) => r.value)]) {
    if (!/\bprivate\b/.test(value) || /\bpublic\b/.test(value)) throw new Error(name + ': Cache-Control "' + value + '" must be "private" and not "public" (prices, D10d)');
  }
  return { fallback: fallbacks[0], rules };
}

// the Cache-Control expected for one app file (tested on its base name, like FilesMatch)
function expectedCache(rel, rules = cacheRules()) {
  const base = path.posix.basename(rel);
  let value = rules.fallback;
  for (const r of rules.rules) if (r.pattern.test(base)) value = r.value;
  return value;
}

// D44: every live answer with its Cache-Control exactly as tools/htaccess-public.txt sets it (a ",public" appended by the
// parent site, a FilesMatch gone from the server); at most 5 files named, then a count
function cacheProblems(entries, rules = cacheRules()) {
  const bad = entries.filter((e) => e.status === 200 && e.cacheControl !== expectedCache(e.rel, rules));
  const out = bad.slice(0, 5).map((e) => e.rel + ': Cache-Control "' + e.cacheControl + '", expected "' + expectedCache(e.rel, rules) +
    '" (tools/htaccess-public.txt, D44)');
  if (bad.length > 5) out.push('... and ' + (bad.length - 5) + ' more file(s) with another Cache-Control');
  return out;
}
function publicFiles(files, pattern = publicPattern()) {
  return files.filter((rel) => pattern.test(path.posix.basename(rel)));
}
// one file with prices that must stay behind the password (a FilesMatch that is too wide would open it too)
const PRIVATE_PROBE = 'js/data.js';

// D41: without login the public files answer 200 (else the installed app gets a white-framed icon) and
// PRIVATE_PROBE still answers 401
async function checkPublic(cfg, files, net = NET) {
  const problems = [];
  const anon = async (rel) => (await fetchOnce(cfg.url + encodePath(rel), { redirect: 'manual' }, rel + ' (without login)', net)).status;
  const pub = publicFiles(files);
  if (!pub.length) problems.push('no file of app/ matches tools/htaccess-public.txt - manifest and icons would stay behind the password');
  for (const rel of pub) {
    const status = await anon(rel);
    if (status !== 200) problems.push('without login ' + rel + ' answers ' + status + ', expected 200 (public for the install, tools/htaccess-public.txt)');
  }
  if (files.includes(PRIVATE_PROBE)) {
    const status = await anon(PRIVATE_PROBE);
    if (status !== 401) problems.push('without login ' + PRIVATE_PROBE + ' answers ' + status + ', expected 401 (password)');
  }
  return problems;
}

// the D9 checks before anything is sent; returns { refused, changed }
async function preflight(cfg, repo, files, blobs, io = IO) {
  const live = await fetchLive(cfg, files, io.net);
  const liveSw = live.entries.find((e) => e.rel === 'sw.js');
  const changed = changedFiles(live.entries, blobs);
  const refused = refusals({
    url: cfg.url, anonStatus: live.anonStatus, appLogin: !!cfg.appUser,
    unreadable: live.entries.filter((e) => e.status !== 200 && e.status !== 404).map((e) => e.rel + ': HTTP ' + e.status),
    branch: repo.branch, head: repo.head, pushed: io.pushedHead(repo.branch), changed,
    localName: cacheName(headText(repo.head, 'sw.js')),
    liveName: liveSw && liveSw.body ? cacheName(liveSw.body.toString('utf8')) : '',
  });
  return { refused, changed };
}

function refuseDelete(reasons, what) {
  for (const p of reasons) console.log('  REFUSED: ' + p);
  console.log('delete-orphans refused (' + reasons.length + ') - ' + what);
  return 1;
}

// DEPLOY-6: --delete-orphans [--dry-run]. Every check comes before the first FTP command that changes anything, and any
// refusal deletes nothing: the live site must equal app/ at HEAD (else the live version may still use a name HEAD
// dropped), the fresh plan must not refuse anything and, for the real run, must have no line outside the reviewed plan
// file; then every file is copied and the copies are checked against the listed sizes. Returns the exit code.
async function deleteOrphans(cfg, repo, files, blobs, opts, io = IO) {
  // the local files first: a wrong name must not cost a network run
  const saved = opts.plan ? readPlan(opts.plan) : null;
  if (opts.savePlan && fs.existsSync(opts.savePlan)) throw new Error('--save-plan: ' + opts.savePlan + ' already exists - pick a new name');
  if (opts.backup) {
    if (fs.existsSync(opts.backup)) throw new Error('--backup: ' + opts.backup + ' already exists - pick a new folder (a copy is never overwritten)');
    if (isInside(opts.backup, APP)) throw new Error('--backup: not inside app/');
  }
  const refused = [];
  const pre = await preflight(cfg, repo, files, blobs, io);
  refused.push(...pre.refused);
  if (pre.changed.length) {
    refused.push(pre.changed.length + ' file(s) of app/ differ from the live site or are missing there (' + pre.changed.slice(0, 3).join(', ') +
      (pre.changed.length > 3 ? ', ...' : '') + ') - the live version may still use names that app/ at ' + repo.sha + ' no longer has: upload first');
  }
  if (refused.length) return refuseDelete(refused, 'nothing listed or deleted');

  const listMore = (folders) => io.listTyped(cfg, folders);
  const plan = orphanPlan(io.listTyped(cfg, appFolders(files)), files, listMore);
  const lines = deleteCommands(plan);
  for (const l of lines) console.log('  ' + (opts.dryRun ? 'would ' : '') + l);
  refused.push(...plan.refused);
  if (saved) {
    for (const l of saved) if (!lines.includes(l)) console.log('  already gone (in the plan, not on the server): ' + l);
    const extra = lines.filter((l) => !saved.has(l));
    if (extra.length) {
      refused.push(extra.length + ' line(s) not in the plan ' + opts.plan + ': ' + extra.slice(0, 5).join(', ') + (extra.length > 5 ? ', ...' : '') +
        ' - orphans nobody reviewed: ask before deleting them');
    }
  }
  if (refused.length) return refuseDelete(refused, 'nothing deleted');
  if (!lines.length) {
    console.log('no orphans on the server: nothing to delete' + (opts.savePlan ? ', no plan written' : ''));
    return 0;
  }
  const counts = plan.files.length + ' file(s) and ' + plan.dirs.length + ' folder(s)';
  const base = cfg.dir.slice(1);
  if (opts.dryRun) {
    // the rehearsal: every file path the deletion would send, asked with SIZE in one session (this server answers SIZE
    // only in binary mode: TYPE I first); a path the server does not know stops it
    if (plan.files.length) io.quote(cfg, ['TYPE I', ...plan.files.map((f) => 'SIZE ' + base + f.rel)]);
    if (opts.savePlan) fs.writeFileSync(opts.savePlan, lines.join('\n') + '\n');
    console.log('dry run: ' + counts + ' would be deleted (every file found by its path on the server)' +
      (opts.savePlan ? '; plan written to ' + opts.savePlan : '') + ' - nothing deleted');
    return 0;
  }

  fs.mkdirSync(opts.backup, { recursive: true });
  io.fetchFiles(cfg, plan.files.map((f) => f.rel), opts.backup);
  fs.writeFileSync(path.join(opts.backup, 'plan.txt'), lines.join('\n') + '\n');
  const bad = checkBackup(plan, opts.backup);
  if (bad.length) return refuseDelete(bad.map((b) => 'backup ' + b), 'nothing deleted');
  console.log('backup: ' + plan.files.length + ' file(s) in ' + opts.backup + ' (sha256.txt, plan.txt)');

  const problems = [];
  try {
    io.quote(cfg, deleteCommands(plan, base));
    console.log('deleted: ' + counts);
  } catch (err) {
    problems.push(err.message);
  }
  // a fresh look: what is left (0 expected), then every app file as after an upload
  const after = orphanPlan(io.listTyped(cfg, appFolders(files)), files, listMore);
  const left = deleteCommands(after);
  for (const l of left) console.log('  still on the server: ' + l);
  if (left.length) problems.push(left.length + ' orphan(s) still on the server');
  problems.push(...after.refused);
  problems.push(...await checkLive(cfg, files, blobs, io.net));
  for (const p of problems) console.log('  CHECK: ' + p);
  console.log(problems.length ? 'delete check FAILED (' + problems.length + ') - the copies are in ' + opts.backup
    : 'delete check OK: no orphans left, ' + cfg.url + ' = app/ at ' + repo.sha + '; copies in ' + opts.backup);
  return problems.length ? 1 : 0;
}

// ---- BACKEND-3aW: --target backend ----
// server/ (committed, at HEAD) goes to two FTP accounts: everything except public-api/ -> iber-backend/ over the account of
// agents/backend.env (closed in that folder, outside public_html), server/public-api/* -> api/ of the app folder over the app
// account. Only committed bytes are sent (git blobs, never the disk); a file is sent only when the server's copy differs
// (compared by downloading it: iber-backend/ has no web address). config.php is created from config.example.php only when it is
// missing (never overwritten: from BACKEND-3b it holds the database password); VERSION = the sha of HEAD, written by the deploy;
// log/ and sessions/ are never sent, listed for deletion or deleted.

const PUBLIC_API_DIR = 'public-api/';
const RESERVED_SERVER = /^(?:config\.php$|VERSION$|log(?:\/|$)|sessions(?:\/|$))/;
// each part: letters, digits, . _ - (a leading dot is fine: .htaccess), never "." or ".."
const BACKEND_NAME = /^(?!\.\.?(?:\/|$))[A-Za-z0-9._-]+(?:\/(?!\.\.?(?:\/|$))[A-Za-z0-9._-]+)*$/;

function blobBytes(id) {
  const r = spawnSync('git', ['cat-file', 'blob', id], { cwd: REPO, maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error('git cat-file ' + id + ': ' + String(r.stderr).trim());
  return r.stdout;
}

// one temporary file for the upload, removed by its name (the bytes come from a git blob, not from the working tree)
function sendBytes(cfg, rel, bytes) {
  const tmp = path.join(os.tmpdir(), 'deploy-send-' + process.pid + '-' + Date.now() + '-' + path.basename(rel));
  fs.writeFileSync(tmp, bytes);
  try {
    putFile(cfg, rel, tmp);
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
  }
}

// the files to send: { backend: [{ remote, bytes, onlyIfMissing? }], app: [...] } in upload order - iber-backend/ first (config.php
// first, VERSION last), then api/.htaccess, api/index.php last (the API answers only when everything it needs is there)
function backendItems(serverBlobs, head, readBlob = blobBytes) {
  const backend = [];
  const app = [];
  for (const rel of [...serverBlobs.keys()].sort()) {
    if (RESERVED_SERVER.test(rel)) throw new Error('server/' + rel + ' is committed, but config.php, VERSION, log/ and sessions/ belong to the server and are never deployed');
    if (!BACKEND_NAME.test(rel)) throw new Error('server/' + rel + ': a name the deploy does not send (letters, digits, . _ - and / only)');
    const bytes = readBlob(serverBlobs.get(rel));
    if (rel.startsWith(PUBLIC_API_DIR)) app.push({ remote: BACKEND_API_DIR + '/' + rel.slice(PUBLIC_API_DIR.length), bytes });
    else backend.push({ remote: rel, bytes });
  }
  if (!app.some((i) => i.remote === BACKEND_API_DIR + '/index.php')) throw new Error('server/public-api/index.php is missing at ' + head.slice(0, 7));
  const example = backend.find((i) => i.remote === 'config.example.php');
  if (!example) throw new Error('server/config.example.php is missing at ' + head.slice(0, 7));
  backend.unshift({ remote: 'config.php', bytes: example.bytes, onlyIfMissing: true });
  backend.push({ remote: 'VERSION', bytes: Buffer.from(head + '\n') });
  const rank = (i) => (i.remote.endsWith('/index.php') ? 1 : 0);
  app.sort((a, b) => rank(a) - rank(b) || a.remote.localeCompare(b.remote));
  return { backend, app };
}

// removes the downloaded copies by name (files, then their folders deepest first), never recursively
function removeCopies(tmp, rels) {
  const files = path.join(tmp, 'files');
  const dirs = new Set([files]);
  for (const rel of rels) {
    const p = backupPath(tmp, rel);
    if (fs.existsSync(p)) fs.unlinkSync(p);
    for (let dir = path.dirname(p); isInside(dir, files); dir = path.dirname(dir)) dirs.add(dir);
  }
  for (const dir of [...dirs].sort((a, b) => b.length - a.length)) if (fs.existsSync(dir)) fs.rmdirSync(dir);
  fs.rmdirSync(tmp);
}

// how each item stands on the server: Map remote -> 'same' | 'differs' | 'missing'. The folders are listed level by level (one FTP
// login each, a folder that is not there is not asked), a file whose size differs is 'differs' at once, the others are downloaded
// over ONE more login and compared byte for byte. An item with onlyIfMissing (config.php) is 'same' when any file is there.
function remoteDiff(cfg, items, io = IO) {
  const parentOf = (remote) => remote.slice(0, remote.lastIndexOf('/') + 1);
  const depth = (folder) => folder.split('/').filter(Boolean).length;
  const wanted = new Set(['']);
  for (const it of items) {
    const parts = parentOf(it.remote).split('/').filter(Boolean);
    for (let i = 1; i <= parts.length; i++) wanted.add(parts.slice(0, i).join('/') + '/');
  }
  const listing = new Map();
  for (let level = ['']; level.length;) {
    const next = [];
    for (const [folder, entries] of io.listTyped(cfg, level)) {
      const byName = new Map(entries.map((e) => [e.name, e]));
      listing.set(folder, byName);
      for (const w of wanted) {
        const e = depth(w) === depth(folder) + 1 && w.startsWith(folder) ? byName.get(w.slice(folder.length, -1)) : null;
        if (e && e.type === 'dir') next.push(w);
      }
    }
    level = next;
  }
  const state = new Map();
  const toFetch = [];
  for (const it of items) {
    const dir = parentOf(it.remote);
    const e = listing.has(dir) ? listing.get(dir).get(it.remote.slice(dir.length)) : null;
    if (!e) state.set(it.remote, 'missing');
    else if (e.type !== 'file') state.set(it.remote, 'differs');
    else if (it.onlyIfMissing) state.set(it.remote, 'same');
    else if (e.size !== null && e.size !== it.bytes.length) state.set(it.remote, 'differs');
    else toFetch.push(it);
  }
  if (toFetch.length) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-backend-'));
    const rels = toFetch.map((it) => it.remote);
    try {
      io.fetchFiles(cfg, rels, tmp);
      for (const it of toFetch) state.set(it.remote, fs.readFileSync(backupPath(tmp, it.remote)).equals(it.bytes) ? 'same' : 'differs');
    } finally {
      removeCopies(tmp, rels);
    }
  }
  return state;
}

// the live API with the app login: every answer JSON, Cache-Control exactly "no-store", no X-Powered-By; GET /api/health 200 with
// the deployed version, /api/nic 404, a POST without Origin 403; without login 401 (the password of the app folder covers api/)
async function apiProblems(cfg, version, net = NET) {
  if (!cfg.appUser) return ['APP_USER / APP_PASS not set - the live API was not probed'];
  const auth = { Authorization: 'Basic ' + Buffer.from(cfg.appUser + ':' + cfg.appPass).toString('base64') };
  const ask = (rel, opts, note = '') => fetchOnce(cfg.url + 'api/' + rel, { redirect: 'manual', ...opts }, (opts.method || 'GET') + ' api/' + rel + note, net);
  const problems = [];
  const anon = await ask('health', {}, ' (without login)');
  if (anon.status !== 401) problems.push('GET api/health without login answers ' + anon.status + ', expected 401 (the password of the app folder)');
  const judge = (label, res, status) => {
    if (res.status !== status) problems.push(label + ' answers ' + res.status + ', expected ' + status);
    const type = res.headers.get('content-type') || '';
    if (!/^application\/json\b/i.test(type)) problems.push(label + ': Content-Type "' + type + '", expected JSON');
    const cache = res.headers.get('cache-control');
    if (cache !== 'no-store') problems.push(label + ': Cache-Control "' + cache + '", expected exactly "no-store"');
    if (res.headers.get('x-powered-by')) problems.push(label + ': X-Powered-By "' + res.headers.get('x-powered-by') + '" is sent, expected none');
  };
  const health = await ask('health', { headers: auth });
  judge('GET api/health', health, 200);
  if (health.status === 200) {
    let body = null;
    try { body = JSON.parse(health.body.toString('utf8')); } catch (err) { /* reported below */ }
    if (!body || body.ok !== true || body.version !== version) problems.push('GET api/health: body is not {"ok":true,"version":"' + version.slice(0, 7) + '..."}');
  }
  judge('GET api/nic', await ask('nic', { headers: auth }), 404);
  judge('POST api/health without Origin', await ask('health', { method: 'POST', headers: auth }), 403);
  return problems;
}

// why the backend may not be sent now ([] = it may): the password on, HEAD pushed, the live sw.js = HEAD's (the service worker
// that skips /api/ must be on the phones' side before the API exists)
async function backendRefusals(cfg, repo, appBlobs, io = IO) {
  const out = [];
  const live = await fetchLive(cfg, ['sw.js'], io.net);
  if (live.anonStatus !== 401) out.push('without login ' + cfg.url + ' answers ' + live.anonStatus + ', expected 401 - password protection is off');
  if (!cfg.appUser) out.push('APP_USER / APP_PASS not set - cannot compare with the live site');
  else if (live.entries[0].status !== 200) out.push('live sw.js: HTTP ' + live.entries[0].status + ' - cannot compare with the live site');
  else if (changedFiles(live.entries, new Map([['sw.js', appBlobs.get('sw.js')]])).length) {
    out.push('the live sw.js differs from app/sw.js at ' + repo.sha + ' - upload the app first (node tools/deploy.cjs --upload): the service worker must skip /api/ before the API exists');
  }
  const pushed = io.pushedHead(repo.branch);
  if (!pushed) out.push('origin/' + repo.branch + ' does not exist - push first');
  else if (pushed !== repo.head) out.push('HEAD ' + repo.head.slice(0, 7) + ' is not origin/' + repo.branch + ' ' + pushed.slice(0, 7) + ' - push (or pull) first');
  return out;
}

// DEPLOY: node tools/deploy.cjs --target backend <--check-only | --dry-run | --upload>. Returns the exit code.
async function mainBackend(opts, io = IO) {
  const load = (file, hint) => {
    if (!fs.existsSync(file)) throw new Error('missing ' + file + ' (' + hint + ')');
    return settings(parseEnv(fs.readFileSync(file, 'utf8')));
  };
  const appCfg = load(opts.env, 'template: README.md, "Hosting"');
  const backCfg = load(opts.backendEnv, 'the FTP account closed in iber-backend/: README.md, "Backend"');
  if (backCfg.host === appCfg.host && backCfg.user === appCfg.user) {
    throw new Error('backend.env holds the same FTP account as deploy.env - the backend needs its own account, closed in iber-backend/');
  }
  const repo = io.checkRepo(opts.anyBranch, ['app', 'server']);
  const appBlobs = io.headBlobs(repo.head);
  const items = backendItems(io.treeBlobs(repo.head, 'server'), repo.head, io.readBlob);
  const all = [...items.backend.map((it) => ({ it, cfg: backCfg, where: 'iber-backend/' })), ...items.app.map((it) => ({ it, cfg: appCfg, where: '' }))];
  console.log('deploy backend ' + repo.branch + ' ' + repo.sha + ': ' + all.length + ' files -> ftp://' + backCfg.host + ' (iber-backend/) and ftp://' + appCfg.host + ' (api/)');
  const diff = () => new Map([
    ...[...remoteDiff(backCfg, items.backend, io)].map(([k, v]) => ['iber-backend/' + k, v]),
    ...[...remoteDiff(appCfg, items.app, io)].map(([k, v]) => [k, v]),
  ]);
  const name = (e) => e.where + e.it.remote;

  if (opts.mode !== 'check-only') {
    const refused = await backendRefusals(appCfg, repo, appBlobs, io);
    if (refused.length) {
      for (const p of refused) console.log('  REFUSED: ' + p);
      console.log('deploy refused (' + refused.length + ') - nothing sent');
      return 1;
    }
    const state = diff();
    const toSend = all.filter((e) => state.get(name(e)) !== 'same');
    if (!toSend.length) {
      console.log('nothing to deploy: the backend on the server already = server/ at ' + repo.sha);
      return 0;
    }
    if (opts.mode === 'dry-run') {
      for (const e of toSend) console.log('  would upload ' + name(e) + (state.get(name(e)) === 'missing' ? ' (missing)' : ''));
      console.log('dry run: ' + toSend.length + ' of ' + all.length + ' files changed, nothing sent');
      return 0;
    }
    for (const e of toSend) {
      io.sendBytes(e.cfg, e.it.remote, e.it.bytes);
      console.log('  uploaded ' + name(e));
    }
    console.log('uploaded ' + toSend.length + ' of ' + all.length + ' files; now comparing all of them and asking the live API');
  }
  const problems = [];
  for (const [file, st] of diff()) if (st !== 'same') problems.push(file + ': ' + (st === 'missing' ? 'missing on the server' : 'differs from server/ at ' + repo.sha));
  problems.push(...await apiProblems(appCfg, repo.head, io.net));
  for (const p of problems) console.log('  CHECK: ' + p);
  console.log(problems.length ? 'deploy check FAILED (' + problems.length + ')' : 'deploy check OK: the backend = server/ at ' + repo.sha + ', ' + appCfg.url + 'api/health answers');
  return problems.length ? 1 : 0;
}

async function main(argv, io = IO) {
  // first, before the settings file, git or the network: a typo must never reach the live site (D29)
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    console.error('deploy: ' + err.message + '\n' + USAGE);
    return 2;
  }
  if (opts.help) {
    console.error(USAGE);
    return 2;
  }
  if (opts.target === 'backend') return mainBackend(opts, io);
  if (!fs.existsSync(opts.env)) throw new Error('missing ' + opts.env + ' (template: README.md, "Hosting")');
  const cfg = settings(parseEnv(fs.readFileSync(opts.env, 'utf8')));
  const zipOut = opts.zip;
  const repo = io.checkRepo(opts.anyBranch);
  const blobs = io.headBlobs(repo.head);
  const files = uploadOrder([...blobs.keys()]);
  if (files.some((f) => f === BACKEND_API_DIR || f.startsWith(BACKEND_API_DIR + '/'))) {
    throw new Error('app/' + BACKEND_API_DIR + '/ is reserved: the folder api/ on the server belongs to the backend (server/public-api/)');
  }

  const target = zipOut ? path.resolve(zipOut) : 'ftp://' + cfg.host + cfg.dir;
  console.log('deploy ' + repo.branch + ' ' + repo.sha + ': ' + files.length + ' files -> ' + target);
  if (opts.mode === 'orphans') {
    const folders = appFolders(files);
    const extra = orphans(io.list(cfg, folders), files);
    for (const rel of extra) console.log('  only on the server ' + rel);
    const perFolder = new Map();
    for (const rel of extra) { const dir = rel.replace(/[^/]*$/, '') || './'; perFolder.set(dir, (perFolder.get(dir) || 0) + 1); }
    const counts = [...perFolder].map(([dir, n]) => dir + ' ' + n).join(', ');
    console.log('orphans: ' + extra.length + ' name(s) on the server not in app/ at ' + repo.sha + ' (' + folders.length + ' folders listed' +
      (counts ? '; ' + counts : '') + ') - nothing deleted; to delete them: --delete-orphans --dry-run first (see --help)');
    return 0;
  }
  if (opts.mode === 'delete-orphans') return deleteOrphans(cfg, repo, files, blobs, opts, io);
  if (opts.mode !== 'check-only') {
    const pre = await preflight(cfg, repo, files, blobs, io);
    for (const f of pre.changed) console.log('  changed ' + f);
    if (pre.refused.length) {
      for (const p of pre.refused) console.log('  REFUSED: ' + p);
      console.log('deploy refused (' + pre.refused.length + ') - nothing sent');
      return 1;
    }
    if (opts.mode === 'zip-changed') {
      const pack = packChanged(pre.changed, zipOut, repo.head);
      if (pack.refused) {
        console.log('  REFUSED: ' + pack.refused);
        console.log('deploy refused (1) - no zip written');
        return 1;
      }
      console.log('zip written: ' + pack.abs + ' (' + pack.only.length + ' of ' + files.length + ' files changed, ' + repo.sha +
        '; list ' + path.basename(pack.abs) + '.sha256.txt) - upload by hand, then --check-only');
      return 0;
    }
    if (!pre.changed.length) {
      console.log('nothing to deploy: ' + cfg.url + ' already = app/ at ' + repo.sha);
      return 0;
    }
    // DEPLOY-5: only the changed files go over FTP (each one is a separate curl = a separate FTP login), in upload order
    const toSend = uploadOrder(pre.changed);
    if (opts.mode === 'dry-run') {
      for (const f of toSend) console.log('  would upload ' + f);
      console.log('dry run: ' + toSend.length + ' of ' + files.length + ' files changed, nothing sent');
      return 0;
    }
    if (opts.mode === 'zip') {
      const abs = writeZip(zipOut);
      console.log('zip written: ' + abs + ' (' + files.length + ' files, ' + repo.sha + ') - upload by hand, then --check-only');
      return 0;
    }
    if (opts.mode !== 'upload') throw new Error('mode ' + opts.mode + ': nothing to do');
    for (const f of toSend) {
      io.send(cfg, f);
      console.log('  uploaded ' + f);
    }
    console.log('uploaded ' + toSend.length + ' of ' + files.length + ' files; now comparing all of them with the live site');
  }
  // every file, not only the uploaded ones: the check after an upload covers the whole app
  const problems = await checkLive(cfg, files, blobs, io.net);
  for (const p of problems) console.log('  CHECK: ' + p);
  console.log(problems.length ? 'deploy check FAILED (' + problems.length + ')' : 'deploy check OK: ' + cfg.url + ' = app/ at ' + repo.sha);
  return problems.length ? 1 : 0;
}

if (require.main === module) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err) => { console.error('deploy: ' + err.message); process.exit(2); }
  );
}

module.exports = { backendItems, remoteDiff, apiProblems, backendRefusals, mainBackend, removeCopies, treeBlobs, BACKEND_API_DIR, USAGE, parseArgs, main, parseEnv, settings, uploadOrder, ftpUrl, configLine, curlUserConfig, curlRun, MANY_URLS, parseMlsd, listTyped, ftpQuote, fetchFiles, orphanPlan, deleteCommands, readPlan, checkBackup, backupPath, deleteOrphans, MAX_DEPTH, encodePath, cacheName, refusals, NET, IO, fetchLive, changedFiles, checkLive, checkPublic, checkHttpRedirect, listFolders, appFolders, orphans, SERVER_ONLY, httpUrl, publicPattern, publicFiles, PRIVATE_PROBE, filesMatchBlocks, cacheRules, expectedCache, cacheProblems, writeZip, subsetTree, packChanged, isInside, branchProblem, headBlobs, gitBlobId, headText };
