'use strict';
const { act, subscribe } = window.afari;
const address = document.querySelector('#address');
const addressIcon = document.querySelector('.address-icon');

let url = '';
let active;
applyIcons();
document.querySelector('button').onclick = () => act('hide-address');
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
  if (data.type !== 'location') return;
  url = data.url;
  if (active !== data.active || document.activeElement !== address) address.value = url;
  active = data.active;
  addressIcon.dataset.icon = url.startsWith('https:') ? 'lock' : 'search';
  applyIcons();
});
