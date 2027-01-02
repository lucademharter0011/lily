// Gemeinsame Bausteine der Brett- und Würfelspiele.
//
// Jedes Spiel exportiert { title, icon, info, over(state), html(ctx), click(data, ctx) }
// und optional submit(form, ctx). ctx = { state, ui, name, act, render }:
//   ui     – Zwischenstand nur auf diesem Gerät (z. B. angetippte Figur), wird
//            bei jedem neuen Stand vom Server geleert
//   name   – Name der anderen Person, schon für HTML gesichert
//   act    – Aktion an den Server schicken

import { t } from '../i18n.js';

export const scoreHtml = (scores, name) => (
  scores.me + scores.them === 0
    ? ''
    : `<div class="cg-score"><span>${t('Siege')}</span><span>${t('Du')} <b>${scores.me}</b> : <b>${scores.them}</b> ${name}</span></div>`
);

export const statusHtml = (title, detail = '', turn = false) => (
  `<div class="cg-status ${turn ? 'turn' : ''}"><b>${title}</b>${detail ? `<small>${detail}</small>` : ''}</div>`
);

export const rematchHtml = `<div class="cg-actions"><button class="btn primary small" data-act="rematch">${t('Revanche')}</button></div>`;

export const resignHtml = `<div class="cg-actions"><button class="btn ghost small" data-act="resign" data-confirm="${t('Wirklich aufgeben?')}">${t('Aufgeben')}</button></div>`;

/** data-act="…" ohne weitere Angaben direkt an den Server schicken. */
export function simpleAction(data, { act }) {
  if (!data.act) return false;
  act({ kind: data.act });
  return true;
}
