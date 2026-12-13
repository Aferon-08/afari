'use strict';

// This test installs real packages. Only use the disposable Windows runner.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { execFileSync, spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');

assert.equal(process.platform, 'win32');
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
const folder = path.join(process.env.LOCALAPPDATA, 'Programs', 'Afari');
const exe = path.join(folder, 'Afari.exe');
const profile = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP, 'afari-test-'));
const state = path.join(profile, 'afari-state.json');
const seen = new Set();

const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost');
  if (url.pathname === '/loaded') {
    seen.add(url.searchParams.get('tab'));
    return response.end();
  }
  response.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
  response.end(`<!doctype html><title>Afari test</title><p>Ready</p><script>
    if (typeof require === 'undefined' && typeof window.afari === 'undefined') {
      fetch('/loaded?tab=' + encodeURIComponent(location.pathname));
    }
  </script>`);
});

function install(version) {
  const installer = path.resolve('Afari-' + version + '-windows-x64-setup.exe');
  execFileSync(installer, ['/S'], { timeout: 90000 });
  assert(fs.existsSync(exe));
  assert(fs.existsSync(path.join(folder, 'resources', 'app.asar')));
  const registry = execFileSync('reg.exe', ['query',
    'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\io.afari.browser',
    '/v', 'DisplayVersion', '/reg:64'], { encoding: 'utf8' });
  assert(registry.includes(version), registry);
  console.log('Installed', version);
}

async function launch() {
  seen.clear();
  const child = spawn(exe, ['--user-data-dir=' + profile], { stdio: 'inherit' });
  for (let i = 0; i < 80 && seen.size < 2; i++) {
    assert.equal(child.exitCode, null, 'Browser exited before loading both pages');
    await delay(500);
  }
  assert.deepEqual(seen, new Set(['/one', '/two']));
  await delay(1200);
  execFileSync('powershell.exe', ['-NoProfile', '-Command',
    ' $p = Get-Process -Id ' + child.pid + '; if (!$p.Responding -or !$p.CloseMainWindow()) { exit 1 }']);
  for (let i = 0; i < 40 && child.exitCode === null; i++) await delay(250);
  assert.equal(child.exitCode, 0, 'Browser did not close normally');
  const data = JSON.parse(fs.readFileSync(state, 'utf8'));
  assert.equal(data.tabs.length, 2);
  assert.equal(data.library.bookmarks[0].title, 'Saved');
  console.log('Responsive window, two isolated pages loaded, normal exit and saved profile');
  return data;
}

async function run() {
  assert(!fs.existsSync(folder));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const tabs = [{ url: base + '/one' }, { url: base + '/two' }];
  fs.writeFileSync(state, JSON.stringify({
    tabs, active: tabs[0].url, restore: true,
    library: { bookmarks: [{ url: tabs[0].url, title: 'Saved' }] }
  }));
  install('0.9.0');
  await launch();
  install('1.0.0');
  const upgraded = await launch();
  fs.writeFileSync(state, JSON.stringify({ ...upgraded, pair: [0, 1], ratio: 55 }));
  const restored = await launch();
  assert.deepEqual(restored.pair, [0, 1]);
  assert.equal(restored.ratio, 55);
  execFileSync(path.join(folder, 'Uninstall Afari.exe'), ['/S'], { timeout: 30000 });
  for (let i = 0; i < 40 && fs.existsSync(exe); i++) await delay(250);
  assert(!fs.existsSync(exe));
  assert(fs.existsSync(state));
  console.log('Upgrade, split restore and uninstall passed');
}

run().then(() => server.close(), error => {
  console.error(error);
  process.exit(1);
});
