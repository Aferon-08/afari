'use strict';

const { dialog } = require('electron');
const fs = require('node:fs/promises');

async function transferBookmarks(browser, importing) {
  const panel = browser.overlay;
  if (panel?.kind !== 'library' || panel.busy) return;
  panel.busy = true;
  const report = message => {
    if (browser.overlay !== panel) return;
    browser.sendOverlay();
    browser.send(browser.popup, { type: 'notice', message });
  };
  const filters = [{ name: 'Afari JSON', extensions: ['json'] }];
  try {
    if (importing) {
      const result = await dialog.showOpenDialog(browser.win, { filters, properties: ['openFile'] });
      if (result.canceled) return;
      const path = result.filePaths[0];
      if ((await fs.stat(path)).size > 8 * 1024 * 1024) return report('Файл больше 8 МБ');
      const items = JSON.parse(await fs.readFile(path, 'utf8'));
      const count = browser.library.merge(items);
      browser.scheduleSave();
      browser.update();
      report('Добавлено закладок · ' + count);
    } else {
      const result = await dialog.showSaveDialog(browser.win, { filters, defaultPath: 'Afari-bookmarks.json' });
      if (result.canceled) return;
      await fs.writeFile(result.filePath, JSON.stringify(browser.library.bookmarks, null, 2), { mode: 0o600 });
      report('Закладки сохранены');
    }
  } catch {
    report(importing ? 'Проверьте файл закладок Afari' : 'Не удалось сохранить файл');
  } finally {
    panel.busy = false;
  }
}

function organize(browser, action, payload) {
  if (browser.overlay?.kind !== 'overview' || !Array.isArray(payload?.ids)) return;
  const tabs = browser.tabs.filter(tab => payload.ids.includes(tab.id) && tab.private === browser.active?.private);
  if (!tabs.length) return;
  if (action === 'visit') {
    browser.closeOverlay();
    browser.selectTab(tabs[0]);
    return;
  }
  if (action === 'pin') {
    const value = !tabs.every(tab => tab.pinned);
    for (const tab of tabs) tab.pinned = value;
    browser.sortPinned();
  }
  if (action === 'mute') {
    const value = !tabs.every(tab => tab.contents.isAudioMuted());
    for (const tab of tabs) tab.contents.setAudioMuted(value);
  }
  if (action === 'save' && !tabs[0].private) {
    for (const tab of tabs) if (!browser.library.saved(tab.url)) browser.library.toggle(tab);
  }
  if (action === 'close') {
    for (const tab of tabs) if (!tab.pinned) browser.closeTab(tab, false);
    if (!browser.active || browser.active.private !== tabs[0].private) browser.closeOverlay();
  }
  browser.update();
  browser.scheduleSave();
  browser.sendOverlay();
}

module.exports = { transferBookmarks, organize };
