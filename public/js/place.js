// Standort und Umkreis im Profil: per GPS, über die Ortssuche oder durch Schieben der Karte.
// Gemerkt wird { lat, lon, name }, auf etwa einen Kilometer gerundet. Die Orte kennt der Server.

import { t, regionText } from './i18n.js';
import { $, esc, toast } from './ui.js';
import { createMap } from './map.js';

const RANGES = [10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 200, 300, 500, 0]; // km, 0 = überall

export const rangeText = (km) => (km ? `${km} km` : t('Überall'));
export const distanceText = (km) => (km ? t`etwa ${km} km entfernt` : t('in deiner Nähe'));

const round = (n) => Math.round(n * 100) / 100;
const valid = (p) => Boolean(p) && Number.isFinite(p.lat) && Number.isFinite(p.lon) && typeof p.name === 'string' && p.name !== '';

/** send: Nachricht an den Server, false ohne Verbindung. onChange: es gibt etwas zu speichern. */
export function setupPlace({ send, onChange }) {
  const input = $('#place-input');
  const list = $('#place-list');
  const slider = $('#range-input');
  const locate = $('#btn-locate');
  let place = null;
  let items = [];
  let active = -1;
  let timer = null;

  const map = createMap($('#map'), { onMove: (spot) => moveTo(spot, false) });
  const range = () => RANGES[slider.value];

  function showPlace() {
    $('#map').classList.toggle('empty', !place);
    input.value = place ? place.name : '';
    input.setCustomValidity(place ? '' : t('Bitte gib an, wo du bist: mit dem Standort-Knopf, der Suche oder auf der Karte.'));
  }

  function showRange() {
    const text = rangeText(range());
    $('#range-text').textContent = text;
    slider.setAttribute('aria-valuetext', text);
    slider.style.setProperty('--fill', `${(slider.value / (RANGES.length - 1)) * 100}%`);
    map.setRange(place ? range() : 0); // ohne Standort die Übersicht
  }

  function set(next, recenter) {
    const first = !place;
    place = next;
    showPlace();
    if (first) showRange();
    close();
    if (recenter) map.show(place);
    onChange();
  }

  /** Stelle ohne Namen (GPS oder Karte): Der Server nennt den nächsten Ort. */
  function moveTo({ lat, lon }, recenter) {
    const spot = { lat: round(lat), lon: round(lon) };
    set({ ...spot, name: t('Dein Standort') }, recenter);
    send({ type: 'place:near', ...spot });
  }

  // ---------- Eigener Standort ----------

  locate.addEventListener('click', () => {
    if (!navigator.geolocation) return void toast(t('Dein Gerät kennt seinen Standort nicht. Such deine Stadt oder schieb die Karte.'));
    locate.disabled = true;
    locate.classList.add('busy');
    const finish = () => {
      locate.disabled = false;
      locate.classList.remove('busy');
    };
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      finish();
      moveTo({ lat: coords.latitude, lon: coords.longitude }, true);
    }, (err) => {
      finish();
      toast(err.code === err.PERMISSION_DENIED
        ? t('lily darf deinen Standort nicht sehen. Erlaube es in den Einstellungen, such deine Stadt oder schieb die Karte.')
        : t('Dein Standort ließ sich nicht bestimmen. Such deine Stadt oder schieb die Karte.'), 5000);
    }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 10 * 60 * 1000 });
  });

  // ---------- Ortssuche ----------

  function close() {
    clearTimeout(timer);
    items = [];
    active = -1;
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }

  function draw(note = '') {
    list.innerHTML = note
      ? `<li class="note">${esc(note)}</li>`
      : items.map((p, i) => `<li role="option" id="place-${i}" data-place="${i}" aria-selected="${i === active}"><b>${esc(p.name)}</b><small>${esc(regionText(p.region))}</small></li>`).join('');
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    if (active >= 0) input.setAttribute('aria-activedescendant', `place-${active}`);
    else input.removeAttribute('aria-activedescendant');
  }

  const pick = ({ name, lat, lon }) => set({ lat, lon, name }, true);
  const query = () => input.value.replace(/\s+/g, ' ').trim();

  input.addEventListener('focus', () => input.select());
  input.addEventListener('input', (e) => {
    e.stopPropagation(); // Tippen allein ändert das Profil nicht
    clearTimeout(timer);
    if (query().length < 2) return void close();
    timer = setTimeout(() => {
      if (!send({ type: 'place:search', q: query() })) draw(t('Gerade keine Verbindung. Versuch es gleich noch einmal.'));
    }, 200);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (items.length) pick(items[Math.max(active, 0)]);
    } else if (list.hidden || !items.length) return;
    else if (e.key === 'ArrowDown') active = (active + 1) % items.length;
    else if (e.key === 'ArrowUp') active = (Math.max(active, 0) - 1 + items.length) % items.length;
    else if (e.key === 'Escape') return void close();
    else return;
    e.preventDefault();
    if (items.length) draw();
  });
  // Sonst verlöre das Feld den Fokus und die Liste wäre beim Klick schon zu.
  list.addEventListener('pointerdown', (e) => e.preventDefault());
  list.addEventListener('click', (e) => {
    const li = e.target.closest('[data-place]');
    if (li) pick(items[Number(li.dataset.place)]);
  });
  input.addEventListener('blur', () => {
    const same = items.find((p) => p.name.toLowerCase() === query().toLowerCase());
    if (same) pick(same);
    else {
      close();
      showPlace(); // nichts ausgewählt: Der bisherige Ort gilt weiter
    }
  });

  slider.addEventListener('input', showRange);

  showPlace();
  showRange();

  return {
    value: () => ({ place, range: range() }),
    load(saved) {
      place = valid(saved.place) ? { lat: saved.place.lat, lon: saved.place.lon, name: saved.place.name } : null;
      const i = RANGES.indexOf(saved.range);
      slider.value = i === -1 ? RANGES.length - 1 : i;
      showPlace();
      showRange();
      if (place) map.show(place);
    },
    onResults({ q, items: found }) {
      if (q !== query() || document.activeElement !== input) return; // veraltet
      items = found;
      active = -1;
      draw(items.length ? '' : t('Diesen Ort kennen wir nicht. Schieb stattdessen die Karte.'));
    },
    onNear({ lat, lon, name }) {
      if (!place || place.lat !== lat || place.lon !== lon || !name) return; // inzwischen weiter
      place.name = name;
      if (document.activeElement !== input) showPlace();
      onChange();
    },
  };
}
