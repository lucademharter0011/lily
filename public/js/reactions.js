// Schnelle Smileys: im Gespräch fliegen sie über die Karte, im Chat hängen sie an einer Nachricht.

import { t } from './i18n.js';
import { $ } from './ui.js';

// Gleiche Liste wie in server/media.js
export const REACTIONS = ['❤️', '😂', '😍', '😘', '😮', '🔥', '👏', '😢'];

export const reactionButtons = () => REACTIONS
  .map((e) => `<button type="button" data-react="${e}" aria-label="${t`Mit ${e} reagieren`}">${e}</button>`).join('');

const MAX_FLYING = 40;

/** onReact(emoji) -> true, wenn die Reaktion rausging */
export function setupCallReactions({ onReact }) {
  const button = $('#btn-react');
  const bar = $('#quick-bar');
  const sky = $('#react-sky');
  let timer = null;
  bar.innerHTML = reactionButtons();

  function open(on) {
    clearTimeout(timer);
    bar.hidden = !on;
    button.setAttribute('aria-expanded', String(on));
    if (on) timer = setTimeout(() => open(false), 6000);
  }

  function fly(emoji) {
    for (let i = 0; i < 3 && sky.childElementCount < MAX_FLYING; i++) {
      const s = document.createElement('span');
      s.textContent = emoji;
      s.style.left = `${12 + Math.random() * 70}%`;
      s.style.fontSize = `${30 + Math.random() * 26}px`;
      s.style.animationDelay = `${i * 0.14}s`;
      sky.append(s);
      setTimeout(() => s.remove(), 2600 + i * 140);
    }
  }

  button.addEventListener('click', () => open(bar.hidden));
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('[data-react]');
    if (!b) return;
    open(true); // bleibt offen, solange man tippt
    if (onReact(b.dataset.react)) fly(b.dataset.react);
  });

  return {
    fly,
    reset() {
      open(false);
      sky.innerHTML = '';
    },
  };
}
