// Sprachen. Der deutsche Text ist zugleich der Schlüssel: t('Abbrechen') oder t`${name} ist dran`
// sucht „Abbrechen“ und „{0} ist dran“ in lang/en.js, lang/es.js und lang/ru.js.
// Der Server schickt Fragen, Begriffe und Fehler auf Deutsch, übersetzt wird erst beim Anzeigen.
// So sieht jede Person ihre eigene Sprache, auch wenn zwei verschiedene miteinander reden.
//
// Mehrzahl: „{0} {0|Karte|Karten}“. Russisch hat drei Formen: „{0} {0|карта|карты|карт}“.

export const LANGUAGES = { de: 'Deutsch', en: 'English', es: 'Español', ru: 'Русский' };
const LOCALES = { de: 'de-DE', en: 'en-GB', es: 'es-ES', ru: 'ru-RU' };
const FORMS = { de: ['one'], en: ['one'], es: ['one'], ru: ['one', 'few'] }; // alles andere: letzte Form
const KEY = 'lily.lang';

function choose() {
  const wanted = [new URLSearchParams(location.search).get('lang'), localStorage.getItem(KEY)];
  for (const l of navigator.languages || [navigator.language]) wanted.push(String(l).slice(0, 2).toLowerCase());
  return wanted.find((l) => l && Object.hasOwn(LANGUAGES, l)) || 'en';
}

export const lang = choose();
export const locale = LOCALES[lang];

let words = {};
if (lang !== 'de') {
  try {
    words = (await import(`./lang/${lang}.js`)).default;
  } catch (err) {
    console.warn('[Sprache]', err.message); // dann eben Deutsch
  }
}

const plural = new Intl.PluralRules(locale);

function fill(text, values) {
  return text.replace(/\{(\d)(?:\|([^}]*))?\}/g, (_, i, forms) => {
    if (forms === undefined) return values[i];
    const list = forms.split('|');
    const at = FORMS[lang].indexOf(plural.select(Number(values[i])));
    return list[at < 0 ? list.length - 1 : at];
  });
}

/** t('Text') oder t`Text mit ${Wert}`. Was nicht im Wörterbuch steht, bleibt, wie es ist. */
export function t(text, ...values) {
  const source = typeof text === 'string' ? text : Array.isArray(text) ? text.reduce((a, part, i) => `${a}{${i - 1}}${part}`) : '';
  const key = source.trim();
  const found = Object.hasOwn(words, key) ? source.replace(key, () => words[key]) : source;
  return values.length ? fill(found, values) : found;
}

/** Landesnamen kommen auf Deutsch vom Server: „Spanien“ -> „Spain“. Bundesländer bleiben. */
let countries = null;
export function regionText(region) {
  if (lang === 'de') return region;
  if (!countries) {
    countries = new Map();
    const from = new Intl.DisplayNames(['de'], { type: 'region', fallback: 'none' });
    const to = new Intl.DisplayNames([lang], { type: 'region', fallback: 'none' });
    for (let a = 65; a < 91; a++) {
      for (let b = 65; b < 91; b++) {
        const code = String.fromCharCode(a, b);
        if (from.of(code)) countries.set(from.of(code), to.of(code));
      }
    }
  }
  const [country, ...rest] = region.split(', ');
  return [countries.get(country) || country, ...rest].join(', ');
}

// ---------- Seite übersetzen ----------

// data-t: Satz mit Links oder Umbrüchen. Im Schlüssel steht für das erste Element <0>…</0>.
function translateRich(el) {
  const children = [...el.children];
  const key = [...el.childNodes].map((n) => {
    const i = children.indexOf(n);
    return i < 0 ? n.data || '' : `<${i}>${n.textContent}</${i}>`;
  }).join('').replace(/\s+/g, ' ').trim();
  if (!Object.hasOwn(words, key)) return;
  el.replaceChildren(...words[key].split(/(<\d>.*?<\/\d>)/).filter(Boolean).map((part) => {
    const m = part.match(/^<(\d)>(.*)<\/\d>$/);
    if (!m) return part;
    children[m[1]].textContent = m[2];
    return children[m[1]];
  }));
}

function translatePage() {
  document.documentElement.lang = lang;
  document.title = t(document.title);
  for (const el of document.querySelectorAll('[data-t]')) translateRich(el);
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const node = walk.currentNode;
    const key = node.data.replace(/\s+/g, ' ').trim();
    if (key && Object.hasOwn(words, key)) node.data = node.data.replace(/\S[\s\S]*\S|\S/, () => words[key]);
  }
  for (const name of ['placeholder', 'title', 'aria-label']) {
    for (const el of document.querySelectorAll(`[${name}]`)) el.setAttribute(name, t(el.getAttribute(name)));
  }
}
if (lang !== 'de') translatePage();

for (const select of document.querySelectorAll('select[data-lang]')) {
  select.innerHTML = Object.entries(LANGUAGES).map(([id, name]) => `<option value="${id}">${name}</option>`).join('');
  select.value = lang;
  select.addEventListener('change', () => {
    localStorage.setItem(KEY, select.value);
    const url = new URL(location.href);
    url.searchParams.delete('lang');
    if (url.href === location.href) location.reload();
    else location.replace(url);
  });
}
