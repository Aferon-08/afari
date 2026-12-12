'use strict';
const { act, subscribe } = window.afari;
const address = document.querySelector('#address');
const addressIcon = document.querySelector('.address-icon');

let url = '';
let active;
applyIcons();
panel.addEventListener('pointermove', event => {
  if (!model?.preferences.motion || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  pointer.x = (event.clientX - panel.clientWidth / 2) * .16;
  pointer.y = event.clientY - panel.clientHeight / 2;
  panel.style.setProperty('--light-x', event.clientX + 'px');
  panel.style.setProperty('--light-y', event.clientY + 'px');
  scheduleFrame();
});
panel.addEventListener('pointerleave', () => {
  pointer = { x: 0, y: 0 };
  panel.style.removeProperty('--light-x');
  panel.style.removeProperty('--light-y');
  scheduleFrame();
});

document.querySelector('.address').addEventListener('submit', event => {
  event.preventDefault();
  if (address.value.trim()) act('address', address.value);
  address.blur();
});

address.addEventListener('focus', () => address.select());
address.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    address.value = url;
    address.blur();
  }
});

subscribe(data => {
  if (data.type === 'address-focus') {
    address.focus({ preventScroll: true });
    address.select();
    return;
  }
  if (data.type === 'address-frame' && data.active === active) {
    scheduleFrame(data.image);
    return;
  }
  if (data.type !== 'location') return;
  if (active !== data.active || data.error) {
    pendingFrame = null;
    region = null;
    bitmap.clearRect(0, 0, texture.width, texture.height);
  }
  model = { preferences: data.preferences, home: !data.active, frame: { x: 0, y: 0 } };
  applyMaterial();
  url = data.url;
  if (active !== data.active || document.activeElement !== address) address.value = url;
  active = data.active;
  addressIcon.dataset.icon = url.startsWith('https:') ? 'lock' : 'search';
  applyIcons();
});
