'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { clipboard, screen } = require('electron');
const { execFileSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');

async function until(label, condition, timeout = 7000) {
  const start = Date.now();
  let lastError;
  do {
    try {
      const result = await condition();
      if (result) return result;
    } catch (error) {
      lastError = error;
    }
    await delay(55);
  } while (Date.now() - start < timeout);
  throw new Error('Timed out: ' + label + (lastError ? ' (' + lastError.message + ')' : ''));
}

function input(contents, keyCode, modifiers = []) {
  contents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
  if (keyCode === 'Enter' && modifiers.length === 0) contents.sendInputEvent({ type: 'char', keyCode: '\r' });
  contents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
}

function click(contents, x, y, button = 'left') {
  contents.sendInputEvent({ type: 'mouseMove', x, y });
  for (const type of ['mouseDown', 'mouseUp']) contents.sendInputEvent({ type, x, y, button, clickCount: 1 });
}

module.exports = async function smoke(browser) {
  const base = process.env.AFARI_TEST_BASE;
  await until('window and renderers', () => browser.armed && !browser.chrome.isLoading() && !browser.popup.isLoading());
  const chrome = script => browser.chrome.executeJavaScript(script);
  if (process.env.AFARI_TEST_SCALE) assert.equal(await chrome('devicePixelRatio'), Number(process.env.AFARI_TEST_SCALE));
  if (process.env.AFARI_TEST_REDUCED) assert.equal(await chrome('matchMedia("(prefers-reduced-motion: reduce)").matches'), true);
  const overlay = script => browser.popup.executeJavaScript(script);
  if (process.env.AFARI_TEST_RESTORE === '1') {
    await until('restored active tab loaded', () => browser.active?.title === 'Cool glass' && !browser.active.loading);
    assert.deepEqual(browser.tabs.map(({ url }) => new URL(url).pathname), ['/cool', '/warm']);
    assert.equal(browser.pair?.length, 2);
    assert.equal(browser.preferences.stacked, true);
    assert.equal(browser.preferences.ratio, 55);
    assert.equal(browser.notes.get(base + '/cool')?.text, 'Тест заметки');
    assert.equal(browser.siteZoom.get('127.0.0.1'), 110);
    const targetWidth = Math.min(930, screen.getPrimaryDisplay().workAreaSize.width);
    assert(Math.abs(browser.win.getContentSize()[0] - targetWidth) <= 1);
    assert.equal(browser.preferences.compact, true);
    assert.equal(browser.preferences.engine, 'bing');
    assert.equal(browser.preferences.accent, 'iris');
    assert.equal(browser.library.bookmarks[0].folder, 'Work');
    assert.equal(browser.preferences.blur, 11);
    assert(browser.articles[0].text.includes('Selected text'));
    assert.equal(browser.sets[0].name, 'Work');
    assert(browser.library.saved(base + '/cool'));
    assert.equal(browser.library.recent.length, 0);
    assert(browser.library.history.some(item => item.url === base + '/history-test'));
    assert.equal(await chrome('document.querySelectorAll(".tab-row").length'), 2);
    console.log('PASS profile and tab order restored in a fresh Electron process');
    browser.win.close();
    return;
  }

  const searchPath = '/search-test';
  let searched = '';
  browser.webSession.webRequest.onBeforeRequest({ urls: ['https://duckduckgo.com/*'] }, (details, callback) => {
    searched = new URL(details.url).searchParams.get('q');
    callback({ redirectURL: base + searchPath });
  });

  await until('new window search focused', () => overlay('document.activeElement?.id === "query"'));
  const homeGlass = () => chrome(`document.body.classList.contains('home') &&
    getComputedStyle(document.querySelector('.surface')).backgroundImage.includes('gradient') &&
    getComputedStyle(document.querySelector('.surface')).boxShadow !== 'none'`);
  assert(await homeGlass());
  assert.equal(await overlay('document.querySelectorAll(".start-links button").length'), 4);
  input(browser.popup, 'Escape');
  await until('escape reveals empty window', () => !browser.overlay && !browser.layer.getVisible());
  await chrome('document.querySelector(".empty button").click()');
  async function submit(query) {
    await until('query input', () => overlay('document.activeElement?.id === "query"'));
    await browser.popup.insertText(query);
    await until('typed query', () => overlay('document.querySelector("#query").value').then(value => value === query));
    input(browser.popup, 'Enter');
  }
  await submit(base + '/warm');
  await until('address opened and titled', () => browser.active?.title === 'Warm glass' && !browser.active.loading);
  assert.equal(await homeGlass(), false);
  const addressColor = () => browser.location.executeJavaScript(`
    Array.from(context.getImageData(source.width / 2, source.height / 2, 1, 1).data)
  `);
  await until('warm address glass', async () => {
    const [red, , blue] = await addressColor();
    return red > blue;
  });
  const warm = browser.active;
  await until('favicon decoded in shell', () => chrome('Boolean(document.querySelector(".favicon img")?.naturalWidth)'));
  assert.equal(await warm.contents.executeJavaScript('typeof require + ":" + typeof window.afari'), 'undefined:undefined');

  async function menuAt(x, y, command) {
    await until('previous panel dismissed', () => !browser.overlay && !browser.layer.getVisible());
    click(browser.active.contents, x, y, 'right');
    await until('native context event: ' + command, () => browser.overlay?.groups?.flat().some(item => item.id === command));
    await until('menu in overlay', () => overlay('document.querySelector("#panel").classList.contains("is-open")'));
    assert.equal(await overlay(`Boolean(document.querySelector('[data-command="${command}"]'))`), true);
  }
  const dismiss = async () => {
    input(browser.popup, 'Escape');
    await until('panel dismissed', () => !browser.overlay && !browser.layer.getVisible());
  };
  await menuAt(330, 210, 'copy-page');
  await until('real page screenshot in glass', () => browser.validBackdrop());
  await delay(270);
  const warmGlass = (await browser.popup.capturePage()).toPNG();
  input(browser.popup, 'Down');
  await until('first keyboard-selected menu row', () => overlay('document.activeElement.dataset.command === "reload"'));
  input(browser.popup, 'Down');
  await until('second keyboard-selected menu row', () => overlay('document.activeElement.dataset.command === "copy-page"'));
  input(browser.popup, 'Enter');
  await until('keyboard closes menu', () => !browser.overlay);
  assert.equal(await clipboard.readText(), base + '/warm');
  console.log('PASS start, focus, URL, favicon, page isolation, context-keyboard copy');

  await menuAt(43, 30, 'open-link');
  await overlay('document.querySelector("[data-command=open-link]").click()');
  await until('context opened local link in new tab', () => browser.active?.title === 'Cool glass');
  await until('cool address glass', async () => {
    const [red, , blue] = await addressColor();
    return blue > red;
  });
  const cool = browser.active;
  await menuAt(330, 210, 'copy-page');
  await until('new backdrop from cool tab', () => browser.validBackdrop());
  await delay(270);
  const coolGlass = (await browser.popup.capturePage()).toPNG();
  assert.notDeepEqual(warmGlass, coolGlass);
  if (process.env.AFARI_TEST_ARTIFACTS) {
    fs.mkdirSync(process.env.AFARI_TEST_ARTIFACTS, { recursive: true });
    fs.writeFileSync(path.join(process.env.AFARI_TEST_ARTIFACTS, 'warm.png'), warmGlass);
    fs.writeFileSync(path.join(process.env.AFARI_TEST_ARTIFACTS, 'cool.png'), coolGlass);
    if (process.platform === 'linux') {
      execFileSync('import', ['-window', 'root', path.join(process.env.AFARI_TEST_ARTIFACTS, 'window.png')]);
    }
  }
  await overlay(`window.drawn = 0;
    const upload = bitmap.putImageData.bind(bitmap);
    bitmap.putImageData = (...args) => { window.drawn++; upload(...args); }; void 0;`);
  let frames = 0;
  const accept = browser.acceptFrame.bind(browser);
  browser.acceptFrame = (...args) => { frames++; accept(...args); };
  await cool.contents.executeJavaScript(`document.documentElement.style.background="white";document.body.animate([{opacity:1},{opacity:.2}],{duration:500,iterations:3})`);
  await delay(1100);
  browser.acceptFrame = accept;
  console.log('Compositor frames in 1.1s:', frames);
  const drawn = await overlay('window.drawn');
  console.log('Glass texture updates in 1.1s:', drawn);
  assert(frames > 6 && drawn > 6);
  click(browser.popup, 80, 90);
  await until('outside click dismisses menu', () => !browser.overlay && !browser.layer.getVisible());
  await menuAt(40, 154, 'copy-image');
  await overlay('document.querySelector("[data-command=copy-image]").click()');
  await until('image copied', () => clipboard.has('image/png'));
  await cool.contents.executeJavaScript(`const r=document.createRange();r.selectNodeContents(document.querySelector("p"));
    const sel=getSelection();sel.removeAllRanges();sel.addRange(r);`);
  await menuAt(56, 100, 'search-selection');
  await dismiss();
  await clipboard.writeText('pasted text');
  await cool.contents.executeJavaScript('document.querySelector("input").focus()');
  await menuAt(56, 67, 'paste');
  await overlay('document.querySelector("[data-command=paste]").click()');
  await until('editable context paste', () => cool.contents.executeJavaScript('document.querySelector("input").value').then(value => value === 'pasted text'));
  console.log('PASS link, image, selection and editable menus, outside dismissal, changing page glass');

  input(cool.contents, 'T', ['control']);
  await submit('северное сияние');
  await until('search engine request routed to results fixture', () => browser.active?.title === 'Search results');
  assert.equal(searched, 'северное сияние');
  input(browser.active.contents, 'W', ['control']);
  await until('close with shortcut', () => browser.active === cool);
  assert(await browser.location.executeJavaScript('!document.querySelector("[data-action=hide-address]")'));
  assert(browser.bar.getVisible());
  input(cool.contents, 'L', ['control']);
  await until('focus address from page', () => browser.location.executeJavaScript('document.activeElement.id === "address"'));
  await browser.location.insertText(base + '/warm');
  input(browser.location, 'Enter');
  await until('address replaced current tab', () => cool.title === 'Warm glass');
  input(cool.contents, 'Left', ['alt']);
  await until('back navigation', () => cool.title === 'Cool glass');
  input(cool.contents, 'Right', ['alt']);
  await until('forward navigation', () => cool.title === 'Warm glass');
  input(cool.contents, 'Left', ['alt']);
  await until('second back navigation', () => cool.title === 'Cool glass');
  browser.act('timeline');
  await until('timeline', () => overlay('document.querySelectorAll("[data-kind=timeline] .page-link").length >= 2'));
  await overlay('document.querySelector(".page-link:not(.chosen)").click()');
  await until('jump to warm', () => cool.title === 'Warm glass' && !browser.layer.getVisible());
  browser.act('back');
  await until('jump back', () => cool.title === 'Cool glass');
  console.log('PASS Ctrl+T, search routing, Ctrl+W, Ctrl+L, back and forward');

  await chrome(`(() => {
    const [first, second] = document.querySelectorAll('.tab-row');
    const transfer = new DataTransfer();
    first.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: transfer }));
    second.dispatchEvent(new DragEvent('dragover', { bubbles: true, dataTransfer: transfer, clientY: second.getBoundingClientRect().bottom - 2 }));
    second.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: transfer }));
    first.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: transfer }));
  })()`);
  await until('tab drag reorders', () => browser.tabs[0] === cool && browser.tabs[1] === warm);
  await chrome(`document.querySelector('.tab-row').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 94, clientY: 117 }))`);
  await until('tab menu', () => browser.overlay?.groups[0].some(item => item.id === 'duplicate'));
  await dismiss();
  await chrome('document.querySelector("[data-action=compact]").click()');
  await until('compacted viewport aligned', () => browser.frame.x === 66);
  browser.win.setSize(930, 650);
  await until('page viewport fills resized window', () => browser.active.view.getBounds().width === 852);
  for (let count = 0; count < 10; count++) browser.act(count % 2 ? 'previous-tab' : 'next-tab');
  assert.equal(browser.active, cool);
  await cool.contents.executeJavaScript('window.scrollTo(0, 100)');
  assert(await cool.contents.executeJavaScript('window.scrollY > 0'));
  console.log('PASS tab drag, tab menu, compact mode, rapid switching, resize, scroll');

  const location = script => browser.location.executeJavaScript(script);
  assert.equal(browser.library.history.length, 0);
  input(cool.contents, 'D', ['control']);
  await until('bookmark indicator', () => location('mark.getAttribute("aria-pressed") === "true"'));
  input(cool.contents, 'B', ['control']);
  await until('bookmark list', () => overlay('document.querySelector(".library-list strong")?.textContent === "Cool glass"'));
  if (process.env.AFARI_TEST_ARTIFACTS) {
    await delay(350);
    const shot = await browser.popup.capturePage();
    fs.writeFileSync(path.join(process.env.AFARI_TEST_ARTIFACTS, 'library.png'), shot.toPNG());
  }
  await dismiss();
  input(cool.contents, 'F', ['control']);
  await until('find focused', () => location('document.activeElement.id === "find"'));
  await browser.location.insertText('Selected');
  await until('find count', () => location('document.querySelector("output").textContent === "1 / 1"'));
  await location('document.querySelector("#find").select()');
  await browser.location.insertText('e');
  await until('multiple matches', () => location('Number(document.querySelector("output").textContent.split("/")[1]) > 1'));
  const firstMatch = await location('matches.textContent');
  input(browser.location, 'Enter');
  await until('next match', () => location('matches.textContent').then(text => text !== firstMatch));
  input(browser.location, 'Enter', ['shift']);
  await until('previous match', () => location('matches.textContent').then(text => text === firstMatch));
  input(browser.location, 'Escape');
  await until('find closed', () => location('!address.hidden'));
  input(cool.contents, 'M', ['control']);
  await until('mute active tab', () => cool.contents.isAudioMuted());
  browser.act('mute');
  input(cool.contents, 'T', ['control']);
  await until('quick search', () => overlay('document.activeElement.id === "query"'));
  assert(await overlay('Boolean(document.querySelector(".suggestions .tile"))'));
  await browser.popup.insertText('Warm glass');
  await until('switch suggestion', () => overlay('document.querySelector(".page-link strong")?.textContent === "Warm glass"'));
  input(browser.popup, 'Down');
  input(browser.popup, 'Enter');
  await until('existing tab selected', () => browser.active === warm && !browser.layer.getVisible());
  browser.selectTab(cool);
  assert.equal(browser.tabs.length, 2);
  console.log('PASS bookmark, live page find, mute and quick tab switch');
  await chrome('document.querySelector("[data-action=settings]").click()');
  await until('settings sheet', () => overlay('Boolean(document.querySelector("select"))'));
  await overlay(`const engine=document.querySelector('select');engine.value='bing';engine.dispatchEvent(new Event('input'));`);
  await overlay(`document.querySelectorAll('.category')[1].click();
    const slider = document.querySelector('[data-pref=blur]');
    slider.value = 11;
    slider.dispatchEvent(new Event('input'));`);
  await overlay('document.querySelector("[data-pref=keepHistory]").click()');
  await until('history enabled', () => browser.preferences.keepHistory);
  await until('blur applied', () => browser.preferences.blur === 11);
  await until('changed settings', () => browser.preferences.engine === 'bing');
  await dismiss();
  await chrome('document.querySelector("[data-action=downloads]").click()');
  assert.equal(browser.frame.y, 10);
  assert.equal(browser.bar.getBounds().y, 19);
  await until('downloads sheet', () => overlay('Boolean(document.querySelector(".no-downloads"))'));
  assert(await overlay('panel.offsetLeft < 70 && panel.offsetTop > innerHeight / 2'));
  await dismiss();
  const downloadPath = path.join(process.env.AFARI_TEST_PROFILE, 'download-test.png');
  browser.webSession.prependOnceListener('will-download', (_event, download) => download.setSavePath(downloadPath));
  cool.contents.downloadURL(base + '/icon.png');
  await until('download completes', () => browser.downloads[0]?.state === 'completed');
  assert.deepEqual(fs.readFileSync(downloadPath), fs.readFileSync(path.join(__dirname, '../src/chrome/icon.png')));

  if (process.env.AFARI_TEST_PUBLIC === '1') {
    if (process.env.HTTPS_PROXY) await browser.webSession.setProxy({ proxyRules: process.env.HTTPS_PROXY });
    for (const [url, title] of [['https://github.com/', 'GitHub'], ['https://nodejs.org/', 'Node.js']]) {
      const tab = browser.createTab(url);
      await until('ordinary HTTPS site ' + url, () => tab.title.includes(title) || tab.error, 12000);
      assert.equal(tab.error, '', 'HTTPS site ' + url + ' failed');
      const result = await tab.contents.executeJavaScript('document.body.innerText.trim().length');
      assert(result > 50);
      browser.closeTab(tab);
      console.log('PASS ordinary HTTPS site ' + url);
    }
  }

  browser.act('tab-menu', { id: warm.id });
  browser.act('command', 'pin');
  assert.equal(browser.tabs[0], warm);
  browser.act('sets');
  await until('set form', () => overlay('!!document.querySelector(".set-form")'));
  await overlay('document.querySelector(".set-form input").value="Work"; document.querySelector(".set-form").requestSubmit()');
  await until('set saved', () => browser.sets.length === 1);
  browser.act('set-open', 0);
  assert.equal(browser.tabs.length, 4);
  assert(browser.active.pinned);
  for (const tab of [...browser.tabs]) if (![warm, cool].includes(tab)) browser.closeTab(tab);
  browser.selectTab(cool);
  console.log('PASS pin, save and reopen sets');
  browser.act('private');
  await until('private search', () => overlay('!!document.querySelector(".private-hint")'));
  await submit(base + '/secret');
  await until('private tab', () => browser.active.private && !browser.active.loading && browser.active.title);
  const secret = browser.active;
  assert(!secret.contents.session.isPersistent());
  browser.pairWith(cool);
  assert(!browser.pair);
  browser.act('notes');
  assert(!browser.overlay);
  await secret.contents.executeJavaScript('localStorage.setItem("private", "yes")');
  assert.equal(await cool.contents.executeJavaScript('localStorage.getItem("private")'), null);
  browser.save();
  assert(!fs.readFileSync(browser.profileFile, 'utf8').includes('/secret'));
  assert(!browser.library.history.some(item => item.url.endsWith('/secret')));
  browser.closeTab(secret);
  assert(!browser.library.recent.some(item => item.url.endsWith('/secret')));
  assert.equal(browser.privateSession, null);
  browser.selectTab(cool);
  console.log('PASS isolated private session and profile exclusion');
  browser.act('reader');
  await until('plain text reader', () => overlay('document.querySelector(".paper")?.innerText.includes("Selected text")'));
  await overlay('document.querySelector(".library-info button:last-child").click()');
  await until('saved text', () => browser.articles.length === 1);
  browser.act('books');
  await until('offline list', () => overlay('!!document.querySelector("[data-kind=books] .page-link")'));
  await overlay('document.querySelector(".page-link").click()');
  await until('offline reading', () => overlay('!!document.querySelector(".paper")'));
  await dismiss();
  console.log('PASS plain text reading and offline copy');
  browser.webSession.prependOnceListener('will-download', (_event, file) =>
    file.setSavePath(path.join(process.env.AFARI_TEST_PROFILE, 'transfer.bin')));
  cool.contents.downloadURL(base + '/transfer');
  await until('transfer started', () => browser.downloads[0].download);
  browser.act('downloads');
  await until('transfer controls', () => overlay('!!document.querySelector("[title=Пауза]")'));
  await overlay('document.querySelector("[title=Пауза]").click()');
  await until('transfer paused', () => browser.downloads[0].paused);
  browser.act('download-pause', browser.downloads[0].id);
  await until('transfer resumed', () => !browser.downloads[0].paused);
  browser.act('download-cancel', browser.downloads[0].id);
  await until('transfer stopped', () => !browser.downloads[0].download);
  browser.act('download-clear');
  assert.equal(browser.downloads.length, 0);
  assert(fs.existsSync(downloadPath));
  await dismiss();
  await cool.contents.executeJavaScript('localStorage.setItem("clean","test")');
  browser.act('settings', 'data');
  await until('site controls', () => overlay('!!document.querySelector(".site-clean")'));
  await overlay('document.querySelector(".site-clean").click()');
  assert.equal(await cool.contents.executeJavaScript('localStorage.getItem("clean")'), 'test');
  await overlay('document.querySelector(".site-clean").click()');
  await until('site cleared', async () => await cool.contents.executeJavaScript('localStorage.getItem("clean")') === null);
  await dismiss();
  console.log('PASS pause, resume, cancel, clear list and site storage');
  input(cool.contents, 'P', ['control', 'shift']);
  await until('palette', () => overlay('!!document.querySelector("[data-kind=palette] input")'));
  await browser.popup.insertText('обзор');
  input(browser.popup, 'Enter');
  await until('tab grid', () => overlay('document.querySelectorAll(".tab-card").length === 2'));
  if (process.env.AFARI_TEST_ARTIFACTS) {
    await delay(320);
    fs.writeFileSync(path.join(process.env.AFARI_TEST_ARTIFACTS, 'overview.png'), (await browser.popup.capturePage()).toPNG());
  }
  await overlay('document.querySelector(".tab-card input").click();document.querySelector("[data-batch=mute]").click()');
  await until('batch mute', () => warm.contents.isAudioMuted());
  warm.contents.setAudioMuted(false);
  await dismiss();
  browser.act('bookmarks');
  await until('bookmark edit', () => overlay('!!document.querySelector("[title^=Изменить]")'));
  await overlay('document.querySelector("[title^=Изменить]").click();document.querySelector(".edit-bookmark input:nth-child(2)").value="Work";document.querySelector(".edit-bookmark").requestSubmit()');
  await until('folder', () => overlay('document.querySelector(".folders option:last-child").textContent === "Work"'));
  await dismiss();
  browser.act('settings');
  await until('appearance settings', () => overlay('!!document.querySelector("[data-pref=accent]")'));
  browser.act('preferences', { dense: true, rail: 280, accent: 'iris' });
  await until('theme applied', () => chrome('document.body.dataset.accent === "iris" && document.querySelector(".tab-row").offsetHeight === 31'));
  await dismiss();
  console.log('PASS command search, tab overview, bookmark editor and appearance');
  input(cool.contents, 'S', ['control', 'shift']);
  await until('split picker', () => overlay('!!document.querySelector("[data-kind=split] .page-link")'));
  await overlay('document.querySelector(".page-link").click()');
  await until('paired', () => browser.pair?.length === 2 && !browser.layer.getVisible());
  assert.equal(browser.pair[0], cool);
  assert(warm.view.getBounds().x > cool.view.getBounds().x);
  await until('divider ready', () => chrome('!document.querySelector("#divider").hidden'));
  const handle = browser.divider;
  const moveX = handle.x + 5;
  browser.chrome.sendInputEvent({ type: 'mouseDown', x: moveX, y: 210, button: 'left', clickCount: 1 });
  browser.chrome.sendInputEvent({ type: 'mouseMove', x: moveX + 50, y: 210, modifiers: ['leftButtonDown'] });
  browser.chrome.sendInputEvent({ type: 'mouseUp', x: moveX + 50, y: 210, button: 'left', clickCount: 1 });
  await until('drag divider', () => browser.preferences.ratio > 50);
  browser.act('resize-pair', 50);
  await until('divider reset', () => chrome('document.querySelector("#divider").getAttribute("aria-valuenow") === "50"'));
  await chrome('document.querySelector("#divider").dispatchEvent(new KeyboardEvent("keydown", {key:"ArrowRight"}))');
  await until('resized panes', () => browser.preferences.ratio === 55 && cool.view.getBounds().width > warm.view.getBounds().width);
  warm.contents.focus();
  await until('active right side', () => browser.active === warm);
  assert(browser.bar.getBounds().x > warm.view.getBounds().x);
  if (process.env.AFARI_TEST_ARTIFACTS && process.platform === 'linux') {
    await delay(350);
    execFileSync('import', ['-window', 'root', path.join(process.env.AFARI_TEST_ARTIFACTS, 'split.png')]);
  }
  browser.act('split');
  await until('layout picker', () => browser.layer.getVisible() && overlay('model?.paired && document.querySelector("[data-kind=split] input")?.value === "55"'));
  await overlay('document.querySelector(".workspace-button").click()');
  await until('stacked panes', () => warm.view.getBounds().y > cool.view.getBounds().y);
  browser.act('pair-swap');
  await until('swapped', () => warm.view.getBounds().y < cool.view.getBounds().y && !browser.layer.getVisible());
  browser.selectTab(cool);
  assert(browser.bar.getBounds().y > cool.view.getBounds().y);
  browser.act('pair-end');
  assert.equal(cool.view.getBounds().width, 852);
  input(cool.contents, 'S', ['control']);
  await until('page tools', () => overlay('!!document.querySelector(".zoom-tools")'));
  await overlay('document.querySelector(".zoom-tools button:last-child").click()');
  await until('per-host zoom', () => browser.siteZoom.get('127.0.0.1') === 110);
  await dismiss();
  const { renderPage } = require('../src/export.cjs');
  const png = await renderPage(cool.contents, 'png');
  const pdf = await renderPage(cool.contents, 'pdf');
  assert.equal(png.toString('ascii', 1, 4), 'PNG');
  assert.equal(pdf.toString('ascii', 0, 4), '%PDF');
  browser.act('notes');
  await until('editor', () => overlay('!!document.querySelector(".note-editor textarea")'));
  await browser.popup.insertText('Тест заметки');
  await dismiss();
  browser.act('notes');
  await until('draft restored', () => browser.layer.getVisible() && overlay('document.querySelector(".note-editor textarea")?.value === "Тест заметки"'));
  if (process.env.AFARI_TEST_ARTIFACTS) {
    await delay(330);
    fs.writeFileSync(path.join(process.env.AFARI_TEST_ARTIFACTS, 'notes.png'), (await browser.popup.capturePage()).toPNG());
  }
  input(browser.popup, 'S', ['control']);
  await until('saved note', () => browser.notes.get(cool.url)?.text === 'Тест заметки' && !browser.layer.getVisible());
  console.log('PASS split layouts, focus, swap, page zoom, PNG, PDF and notes');
  const extra = browser.createTab(base + '/history-test');
  await until('record navigation', () => browser.library.history[0]?.url === extra.url);
  browser.act('history');
  await until('history listing', () => overlay('document.querySelector(".library-list .page-link")?.title.endsWith("/history-test")'));
  await overlay('document.querySelector(".library-info button:last-child").click()');
  assert(browser.library.history.length);
  await overlay('document.querySelector(".library-info button:last-child").click()');
  await until('history cleared', () => !browser.library.history.length);
  await dismiss();
  browser.closeTab(extra);
  input(browser.active.contents, 'T', ['control', 'shift']);
  await until('reopened closed page', () => browser.active.url === extra.url && browser.active !== extra);
  await until('reopened navigation recorded', () => browser.library.history[0]?.url === extra.url);
  browser.closeTab(browser.active);
  browser.closeTab(warm);
  browser.closeTab(cool);
  await until('last tab automatically opens focused search', () => browser.overlay?.kind === 'search' &&
    overlay('document.activeElement?.id === "query"'));
  await dismiss();
  assert(await homeGlass());
  await until('home bookmark tile', () => chrome('Boolean(document.querySelector("#favorites .tile")?.offsetWidth)'));
  await chrome('document.querySelector("#favorites .tile").click()');
  await until('favorite opened', () => browser.active?.url === base + '/cool');
  const coolRestored = browser.active;
  browser.createTab(base + '/warm', false);
  await until('final state ready to save', () => coolRestored.title === 'Cool glass');
  browser.pairWith(browser.tabs[1]);
  console.log('PASS settings, downloads panel, closing last tab, preparing session for restart');
  browser.win.close();
};
