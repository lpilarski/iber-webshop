// Upload app/ to the web host over FTPS (TLS required) and check the live site afterwards.
// Uses curl (built into Windows 10+), no npm dependencies. Settings and passwords: agents/deploy.env
// (outside git, see "Hosting" in README.md). Only committed files of app/ on a clean main are uploaded.
// Remote files are only added or overwritten, never deleted (the host's .htaccess / password files stay).
//
// Usage: node tools/deploy.cjs [--dry-run] [--check-only] [--any-branch] [--env <file>]
//   --dry-run     print what would be uploaded, upload nothing
//   --check-only  skip the upload, only compare the live site with app/
//   --any-branch  allow a branch other than main (test uploads only)
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const REPO = path.resolve(__dirname, '..');
const APP = path.join(REPO, 'app');
const DEFAULT_ENV = path.join(REPO, 'agents', 'deploy.env');
const DEFAULT_URL = 'https://app.i-ber.de/';
const PLACEHOLDER = /^wpisz-tu-/;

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

// curl config line for the login, read from stdin (-K -) so the password never shows in the process list
function curlUserConfig(user, pass) {
  const quote = (s) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return 'user = "' + quote(user + ':' + pass) + '"\n';
}

function git(args) {
  const r = spawnSync('git', args, { cwd: REPO, encoding: 'utf8' });
  if (r.status !== 0) throw new Error('git ' + args.join(' ') + ': ' + (r.stderr || '').trim());
  return r.stdout.trim();
}

// committed files of app/, relative to app/ ('/' separators)
function appFiles() {
  return git(['ls-files', '--', 'app']).split('\n').filter(Boolean).map((f) => f.replace(/^app\//, ''));
}

function checkRepo(anyBranch) {
  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']);
  if (branch !== 'main' && !anyBranch) throw new Error('on branch ' + branch + ': deploy only from main (or --any-branch)');
  if (git(['status', '--porcelain', '--', 'app'])) throw new Error('app/ has uncommitted changes - commit first');
  return { branch, sha: git(['rev-parse', '--short', 'HEAD']) };
}

function upload(cfg, rel) {
  const r = spawnSync('curl', [
    '--silent', '--show-error', '--ssl-reqd', '--ftp-create-dirs', '--max-time', '120',
    '-K', '-', '-T', path.join(APP, rel), ftpUrl(cfg, rel),
  ], { input: curlUserConfig(cfg.user, cfg.pass), encoding: 'utf8' });
  if (r.error) throw new Error('curl not found: ' + r.error.message);
  if (r.status !== 0) throw new Error('upload ' + rel + ' failed (curl ' + r.status + '): ' + (r.stderr || '').trim());
}

function sha(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

// compares every app file on the live site with the local copy; also checks that the password prompt is on
async function checkLive(cfg, files) {
  const problems = [];
  const anon = await fetch(cfg.url, { redirect: 'manual' });
  if (cfg.appUser) {
    if (anon.status !== 401) problems.push('without login ' + cfg.url + ' answers ' + anon.status + ', expected 401 (password)');
  } else {
    problems.push('APP_USER / APP_PASS not set - live files not compared');
    return problems;
  }
  const auth = 'Basic ' + Buffer.from(cfg.appUser + ':' + cfg.appPass).toString('base64');
  for (const rel of files) {
    const res = await fetch(cfg.url + encodePath(rel), { headers: { Authorization: auth } });
    if (res.status !== 200) { problems.push(rel + ': HTTP ' + res.status); continue; }
    const live = Buffer.from(await res.arrayBuffer());
    if (sha(live) !== sha(fs.readFileSync(path.join(APP, rel)))) problems.push(rel + ': live file differs from app/');
  }
  return problems;
}

async function main(argv) {
  const flag = (f) => argv.includes(f);
  const envAt = argv.indexOf('--env');
  const envFile = envAt >= 0 ? path.resolve(argv[envAt + 1] || '') : DEFAULT_ENV;
  if (!fs.existsSync(envFile)) throw new Error('missing ' + envFile + ' (template: README.md, "Hosting")');
  const cfg = settings(parseEnv(fs.readFileSync(envFile, 'utf8')));
  const repo = checkRepo(flag('--any-branch'));
  const files = uploadOrder(appFiles());

  console.log('deploy ' + repo.branch + ' ' + repo.sha + ': ' + files.length + ' files -> ftp://' + cfg.host + cfg.dir);
  if (flag('--dry-run')) {
    for (const f of files) console.log('  would upload ' + f);
    return 0;
  }
  if (!flag('--check-only')) {
    for (const f of files) {
      upload(cfg, f);
      console.log('  uploaded ' + f);
    }
  }
  const problems = await checkLive(cfg, files);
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

module.exports = { parseEnv, settings, uploadOrder, ftpUrl, curlUserConfig, encodePath };
