'use strict';

const { webUrl } = require('./model.cjs');

function entry(page) {
  const url = webUrl(page?.url);
  if (!url || url.length > 8192) return null;
  const title = typeof page.title === 'string' ? page.title.trim().slice(0, 512) : '';
  const folder = typeof page.folder === 'string' ? page.folder.trim().slice(0, 60) : '';
  return { url, folder, title: title || new URL(url).hostname,
    time: Number.isSafeInteger(page.time) && page.time > 0 && page.time <= Date.now() ? page.time : Date.now() };
}

function restoreList(list, limit = Infinity) {
  const unique = new Map();
  if (Array.isArray(list)) {
    for (const raw of list) {
      const item = entry(raw);
      if (item && !unique.has(item.url)) unique.set(item.url, item);
      if (unique.size >= limit) break;
    }
  }
  return [...unique.values()];
}

class Library {
  constructor(saved) {
    this.bookmarks = restoreList(saved?.bookmarks);
    this.history = restoreList(saved?.history, 500);
    this.recent = [];
  }

  remember(list, page) {
    const item = entry(page);
    if (!item) return;
    this.remove(list, item.url);
    this[list].unshift(item);
    if (list === 'recent') this.recent.splice(20);
    if (list === 'history') this.history.splice(500);
  }

  remove(list, url) {
    this[list] = this[list].filter(item => item.url !== url);
  }

  merge(items) {
    if (!Array.isArray(items)) throw new TypeError('Expected bookmark list');
    const before = this.bookmarks.length;
    this.bookmarks = restoreList([...this.bookmarks, ...items]);
    return this.bookmarks.length - before;
  }

  edit({ url, folder, title }) {
    const current = this.bookmarks.find(item => item.url === url);
    if (current) Object.assign(current, entry({ ...current, folder, title }));
  }

  saved(url) {
    return this.bookmarks.some(item => item.url === url);
  }

  toggle(page) {
    if (this.saved(page.url)) this.remove('bookmarks', page.url);
    else this.remember('bookmarks', page);
  }

  toJSON() {
    return { bookmarks: this.bookmarks, history: this.history };
  }
}

module.exports = { Library };
