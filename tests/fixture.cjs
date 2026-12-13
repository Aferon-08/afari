'use strict';

const fs = require('node:fs');
const path = require('node:path');

function fixture(request, response) {
  if (request.url === '/transfer') {
    response.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': 1024000 });
    let count = 0;
    const timer = setInterval(() => {
      response.write(Buffer.alloc(10240));
      if (++count === 100) response.end();
    }, 25);
    response.on('close', () => clearInterval(timer));
    return;
  }
  if (request.url === '/icon.png' || request.url === '/favicon.ico') {
    response.setHeader('content-type', 'image/png');
    response.end(fs.readFileSync(path.join(__dirname, '../src/chrome/icon.png')));
    return;
  }
  const warm = request.url.startsWith('/warm');
  const title = warm ? 'Warm glass' : request.url.startsWith('/cool') ? 'Cool glass' : 'Search results';
  const colors = warm ? ['#fff0bd', '#ff5757'] : ['#14214f', '#467def'];
  response.setHeader('content-type', 'text/html; charset=utf-8');
  response.end(`<!doctype html><meta charset="utf-8"><title>${title}</title><link rel="icon" href="/icon.png">
    <style>
    body{margin:0;height:160vh;background:linear-gradient(137deg,${colors[0]},${colors[1]});font:18px system-ui}
    a{position:absolute;top:24px;left:25px}input{position:absolute;left:25px;top:58px}
    p{position:absolute;top:91px;left:25px;margin:0}img{position:absolute;top:135px;left:25px;width:50px}
    </style>
    <a href="/cool">Local link</a><input aria-label="test field"><p>Selected text for testing</p>
    <img alt="test image" src="/icon.png">`);
}

module.exports = fixture;
