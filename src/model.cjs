'use strict';

const engines = {
  duckduckgo: 'https://duckduckgo.com/?q=',
  google: 'https://www.google.com/search?q=',
  yandex: 'https://ya.ru/search/?text=',
  youtube: 'https://www.youtube.com/results?search_query=',
  wiki: 'https://ru.wikipedia.org/wiki/Special:Search?search=',
  bing: 'https://www.bing.com/search?q='
};

function webUrl(value) {
  try {
    const url = new URL(value);
    return /^(https?:)$/.test(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function searchUrl(query, engine) {
  return (Object.hasOwn(engines, engine) ? engines[engine] : engines.duckduckgo) + encodeURIComponent(query);
}

function resolveInput(input, engine) {
  const value = input.trim();
  if (!value) return null;
  const shortcut = value.match(/^!(g|d|ya|yt|w|b)\s+(.+)$/i);
  if (shortcut) {
    const aliases = { g: 'google', d: 'duckduckgo', ya: 'yandex', yt: 'youtube', w: 'wiki', b: 'bing' };
    return searchUrl(shortcut[2], aliases[shortcut[1].toLowerCase()]);
  }
  const explicit = webUrl(value);
  if (explicit) return explicit;
  const host = /^(?:localhost|\[[0-9a-f:]+\]|(?:[\p{L}\p{N}-]+\.)+[\p{L}\p{N}-]+)(?::\d+)?(?:[/?#][^\s]*)?$/iu;
  if (host.test(value)) {
    const local = /^(?:localhost|127(?:\.\d+){3}|\[::1\])(?=[:/?#]|$)/i.test(value);
    const url = webUrl((local ? 'http://' : 'https://') + value);
    if (url) return url;
  }
  return searchUrl(value, engine);
}

const defaults = {
  startPanel: true, stacked: false, ratio: 50, eco: false, accent: 'mint', dense: false, rail: 248, showTiles: true,
  keepHistory: false, compact: false, restore: true, engine: 'duckduckgo',
  adaptive: true, transparent: true, motion: true, refraction: 16,
  blur: 7, tint: 53, zoom: 100, backgroundLinks: false,
  spellcheck: true, autoSearch: true, askDownload: true
};

function options(saved) {
  const values = { ...defaults };
  for (const [key, initial] of Object.entries(defaults)) {
    if (typeof initial === 'boolean' && typeof saved[key] === 'boolean') values[key] = saved[key];
  }
  if (['mint', 'iris', 'sky', 'peach', 'rose'].includes(saved.accent)) values.accent = saved.accent;
  if (Object.hasOwn(engines, saved.engine)) values.engine = saved.engine;
  for (const [key, min, max] of [['ratio', 35, 65], ['rail', 248, 320], ['blur', 0, 24], ['tint', 30, 85], ['refraction', 0, 32], ['zoom', 50, 200]]) {
    if (Number.isInteger(saved[key])) values[key] = Math.max(min, Math.min(max, saved[key]));
  }
  return values;
}

function restoreProfile(saved) {
  saved = saved && typeof saved === 'object' ? saved : {};
  const tabs = Array.isArray(saved.tabs)
    ? saved.tabs.slice(0, 60).map(tab => webUrl(tab?.url)).filter(Boolean)
    : [];
  const active = webUrl(saved.active);
  return {
    tabs,
    activeIndex: Number.isInteger(saved.activeIndex) && tabs[saved.activeIndex] === active
      ? saved.activeIndex : Math.max(0, tabs.indexOf(active)),
    ...options(saved)
  };
}

module.exports = { options, webUrl, searchUrl, resolveInput, restoreProfile };
