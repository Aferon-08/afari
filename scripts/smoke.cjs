'use strict';

const { spawn } = require('node:child_process');
const { mkdtemp, rm } = require('node:fs/promises');
const os = require('node:os');
const http = require('node:http');
const fixture = require('../tests/fixture.cjs');
const path = require('node:path');
const electron = require('electron');

async function run() {
  const profile = await mkdtemp(path.join(os.tmpdir(), 'afari-smoke-'));
  const server = http.createServer(fixture);
  const root = path.join(__dirname, '..');
  const extra = ['--disable-setuid-sandbox'].filter(() => process.env.AFARI_USERNS === '1');
  if (process.env.AFARI_TEST_REDUCED) extra.push('--force-prefers-reduced-motion');
  if (process.env.AFARI_TEST_SCALE) extra.push('--force-device-scale-factor=' + process.env.AFARI_TEST_SCALE);
  const launch = async restore => {
    const child = spawn(electron, [...extra, root, '--afari-smoke'], {
      env: {
        ...process.env,
        AFARI_TEST_BASE: 'http://127.0.0.1:' + server.address().port,
        AFARI_TEST_PROFILE: profile, AFARI_TEST_RESTORE: restore ? '1' : '0'
      },
      stdio: 'inherit'
    });
    const timer = setTimeout(() => child.kill(), 55000);
    try {
      await new Promise((resolve, reject) => {
        child.on('error', reject);
        child.on('exit', (code, signal) => code === 0 ? resolve() : reject(new Error('Electron exited: ' + (signal || code))));
      });
    } finally {
      clearTimeout(timer);
    }
  };
  try {
    await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
    await launch(false);
    await launch(true);
  } finally {
    server.close();
    await rm(profile, { recursive: true, force: true });
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
