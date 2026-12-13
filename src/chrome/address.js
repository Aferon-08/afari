'use strict';
const { act, subscribe } = window.afari;
const address = document.querySelector('#address');
const addressIcon = document.querySelector('.address-icon');

let url = '';
let active;
applyIcons();
const pageTools = button('Инструменты страницы · Ctrl+S', 'more');
pageTools.hidden = true;
pageTools.onclick = () => act('page-tools');
const mark = button('Добавить закладку · Ctrl+D', 'bookmark');
mark.id = 'bookmark';
mark.hidden = true;
mark.onclick = () => act('bookmark');
const find = document.createElement('input');
find.id = 'find';
find.autocomplete = 'off';
find.maxLength = 1024;
find.placeholder = 'Найти на странице';
find.setAttribute('aria-label', find.placeholder);
const matches = document.createElement('output');
matches.setAttribute('aria-live', 'polite');
const prev = button('Предыдущее · Shift+Enter', 'up');
const next = button('Следующее · Enter', 'down');
const done = button('Закрыть поиск · Esc', 'close');
const tools = [find, matches, prev, next, done];
for (const el of tools) el.hidden = true;
panel.append(mark, pageTools, ...tools);
function findMode(on) {
  for (const el of tools) el.hidden = !on;
  address.hidden = on;
  pageTools.hidden = on || !active;
  mark.hidden = on || !active;
  if (on) {
    find.focus();
    find.select();
  } else {
    find.value = matches.textContent = '';
  }
}
function query(repeat, back = false) {
  if (!find.value) matches.textContent = '';
  act('find-query', { text: find.value, repeat, back });
}
find.oninput = () => query(false);
find.onkeydown = event => {
  if (event.key === 'Enter' && !event.isComposing) {
    event.preventDefault();
    query(true, event.shiftKey);
  }
};
prev.onclick = () => query(true, true);
next.onclick = () => query(true);
done.onclick = () => act('find-end');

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

panel.querySelector('form').addEventListener('submit', event => {
  event.preventDefault();
  if (address.hidden) return;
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
  if (data.type === 'find') return findMode(true);
  if (data.type === 'find-end') return findMode(false);
  if (data.type === 'matches') {
    matches.textContent = data.count ? data.current + ' / ' + data.count : 'Не найдено';
    return;
  }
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
  pageTools.hidden = !active || address.hidden;
  mark.hidden = !active || address.hidden;
  mark.disabled = data.error || data.private;
  panel.classList.toggle('incognito', data.private);
  addressIcon.title = data.private ? 'Приватная вкладка' : '';
  mark.setAttribute('aria-pressed', String(data.bookmarked));
  mark.title = data.private ? 'Закладки отключены в приватной вкладке' : (data.bookmarked ? 'Удалить закладку' : 'Добавить закладку') + ' · Ctrl+D';
  mark.setAttribute('aria-label', mark.title);
  addressIcon.dataset.icon = data.private ? 'private' : url.startsWith('https:') ? 'lock' : 'search';
  applyIcons();
});
