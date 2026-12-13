'use strict';

const panel = document.querySelector('#panel');
const source = document.querySelector('#glass-source');
let model;
const context = source.getContext('2d');
const texture = document.createElement('canvas');
const bitmap = texture.getContext('2d');
let pendingFrame;
let region;
let drawing = false;
let pointer = { x: 0, y: 0 };

function scheduleFrame(frame) {
  if (frame) pendingFrame = frame;
  if (drawing) return;
  drawing = true;
  requestAnimationFrame(() => {
    drawing = false;
    if (!model || panel.hidden) return;
    if (pendingFrame) {
      const { pixels, width, height } = pendingFrame;
      region = pendingFrame.region;
      pendingFrame = null;
      if (texture.width !== width || texture.height !== height) {
        texture.width = width;
        texture.height = height;
      }
      // Electron uses premultiplied BGRA on Windows and Linux.
      const rgba = new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.byteLength);
      for (let i = 0; i < rgba.length; i += 4) {
        const blue = rgba[i];
        rgba[i] = rgba[i + 2];
        rgba[i + 2] = blue;
      }
      bitmap.putImageData(new ImageData(rgba, width, height), 0, 0);
    }
    const { frame, preferences } = model;
    const w = panel.clientWidth + 48;
    const h = panel.clientHeight + 48;
    if (source.width !== w || source.height !== h) {
      source.width = w;
      source.height = h;
    }
    context.clearRect(0, 0, w, h);
    if (!region && !frame.width) return;
    const strength = preferences.refraction / 100;
    const dx = preferences.motion ? pointer.x * strength : 0;
    const dy = preferences.motion ? pointer.y * strength : 0;
    const x = frame.x + (region?.x || 0) - panel.offsetLeft + 23;
    const y = frame.y + (region?.y || 0) - panel.offsetTop + 23;
    // Increase magnification progressively towards the bevel.
    for (let ring = 0; ring < 4; ring++) {
      const scale = 1 + strength * (1.7 - ring * .4);
      const inset = ring ? 18 + ring * 7 : 0;
      context.save();
      context.beginPath();
      context.roundRect(inset, inset, w - inset * 2, h - inset * 2, 20);
      context.clip();
      context.translate(w / 2 + dx, h / 2 + dy);
      context.scale(scale, scale);
      context.drawImage(texture, x - w / 2, y - h / 2, region?.width || frame.width, region?.height || frame.height);
      context.restore();
      if (!strength) break;
    }
  });
}

function applyMaterial() {
  const prefs = model.preferences;
  document.body.dataset.accent = prefs.accent;
  document.body.classList.toggle('still', !prefs.motion);
  document.body.classList.toggle('clear-home', model.home && prefs.transparent);
  panel.style.setProperty('--blur', prefs.blur + 'px');
  panel.style.setProperty('--tint', prefs.tint + '%');
  scheduleFrame();
}
