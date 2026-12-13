'use strict';

const { webUrl } = require('./model.cjs');

// Executed in a separate JS world. Only visible plain text crosses into the UI.
function extract() {
  const root = document.querySelector('article') || document.querySelector('main') || document.body;
  return (window.getSelection().toString().trim() || root?.innerText || '').trim().slice(0, 100000);
}

async function article(tab) {
  const url = webUrl(tab.contents.getURL());
  if (!url) return;
  const text = await tab.contents.executeJavaScriptInIsolatedWorld(1001, [{ code: '(' + extract.toString() + ')()' }]);
  if (tab.contents.isDestroyed() || url !== tab.contents.getURL()) return;
  return { url, title: tab.title || new URL(url).hostname, text };
}

function restoreArticles(items) {
  if (!Array.isArray(items)) return [];
  return items.filter(item => webUrl(item?.url) && typeof item.title === 'string' && typeof item.text === 'string')
    .slice(0, 30).map(({ title, url, text }) => ({ title: title.slice(0, 512), url, text: text.slice(0, 100000) }));
}

module.exports = { article, restoreArticles };
