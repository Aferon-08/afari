'use strict';

const fs = require('node:fs/promises');

async function renderPage(contents, format) {
  if (format === 'pdf') return contents.printToPDF({ printBackground: true, pageSize: 'A4' });
  if (format !== 'png') throw new Error('Unsupported file format');
  const image = await contents.capturePage();
  if (image.isEmpty()) throw new Error('Empty image');
  return image.toPNG();
}

async function exportPage(browser, format) {
  const { dialog, clipboard } = require('electron');
  const tab = browser.active;
  const panel = browser.overlay;
  if (!tab || tab.error || panel?.kind !== 'page-tools' || panel.busy ||
      !['pdf', 'png', 'copy-image', 'copy-link'].includes(format)) return;
  const url = tab.url;
  const report = message => {
    if (browser.overlay === panel) browser.send(browser.popup, { type: 'notice', message });
  };
  panel.busy = true;
  try {
    if (format === 'copy-link') {
      clipboard.writeText(url);
      return report('Адрес скопирован');
    }
    if (format === 'copy-image') {
      const image = await tab.contents.capturePage();
      if (image.isEmpty() || tab.url !== url) throw new Error();
      clipboard.writeImage(image);
      return report('Снимок скопирован');
    }
    const result = await dialog.showSaveDialog(browser.win, {
      defaultPath: 'Afari-' + new URL(url).hostname.replace(/[^a-z0-9.-]/gi, '_') + '.' + format,
      filters: [{ name: format.toUpperCase(), extensions: [format] }]
    });
    if (result.canceled) return report('Сохранение отменено');
    if (!result.filePath.toLowerCase().endsWith('.' + format)) return report('Укажите расширение .' + format);
    if (tab.url !== url || browser.active !== tab) return report('Страница изменилась');
    report('Подготовка файла…');
    const data = await renderPage(tab.contents, format);
    if (tab.url !== url) return report('Страница изменилась');
    await fs.writeFile(result.filePath, data);
    report('Файл сохранён');
  } catch {
    report('Не удалось сохранить страницу');
  } finally {
    panel.busy = false;
  }
}

module.exports = { exportPage, renderPage };
