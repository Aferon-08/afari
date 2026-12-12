'use strict';

const { webUrl } = require('./model.cjs');

const imageType = /^image\/(?:png|webp|jpeg|gif|x-icon|vnd\.microsoft\.icon|avif)$/i;
const maxBytes = 96 * 1024;

async function readFavicon(session, urls) {
  for (const candidate of urls.slice(0, 3)) {
    if (/^data:image\/(?:png|webp|jpeg|gif|x-icon|avif);base64,[a-z0-9+/=]+$/i.test(candidate)
        && candidate.length <= maxBytes) return candidate;
    const url = webUrl(candidate);
    if (!url) continue;
    try {
      const response = await session.fetch(url, {
        credentials: 'omit',
        redirect: 'error',
        signal: AbortSignal.timeout(3500)
      });
      const type = response.headers.get('content-type')?.split(';')[0];
      if (!response.ok || !response.body || !imageType.test(type)
          || Number(response.headers.get('content-length')) > maxBytes) {
        await response.body?.cancel();
        continue;
      }
      const reader = response.body.getReader();
      const parts = [];
      let length = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.length;
        if (length > maxBytes) {
          await reader.cancel();
          break;
        }
        parts.push(value);
      }
      if (length > 0 && length <= maxBytes) {
        return 'data:' + type + ';base64,' + Buffer.concat(parts, length).toString('base64');
      }
    } catch {
      // Invalid or unavailable favicons use the local globe icon.
    }
  }
  return '';
}

module.exports = { readFavicon };
