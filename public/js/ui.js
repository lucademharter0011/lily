export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

let toastTimer;
export function toast(text, ms = 3200) {
  const el = $('#toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

export function showScreen(name) {
  for (const s of $$('.screen')) s.classList.toggle('active', s.id === `screen-${name}`);
  const tab = name === 'start' ? 'search' : name;
  document.body.classList.toggle('in-call', name === 'call'); // ohne Navigation
  if (name !== 'chats') document.body.classList.remove('chat-open');
  for (const b of $$('[data-nav]')) {
    if (b.dataset.nav === tab) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
}
export const currentScreen = () => $('.screen.active').id.replace('screen-', '');

export function formatTime(ms) {
  const s = Math.floor(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
