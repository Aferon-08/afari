'use strict';

const engines = {
  duckduckgo: 'https://duckduckgo.com/?q=',
  google: 'https://www.google.com/search?q=',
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
    compact: saved.compact === true,
    restore: saved.restore !== false,
    engine: Object.hasOwn(engines, saved.engine) ? saved.engine : 'duckduckgo'
  };
}

module.exports = { webUrl, searchUrl, resolveInput, restoreProfile };
