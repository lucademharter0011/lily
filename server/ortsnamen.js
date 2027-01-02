'use strict';

// Große Orte, wie man sie auf Spanisch, Russisch und (wo GeoNames nichts hat) Englisch nennt.
// Angezeigt wird immer der Name aus der Ortsliste. Andere russisch geschriebene Orte findet transliterate().

const ALIASES = {
  Berlin: 'Берлин|Berlín', Hamburg: 'Гамбург|Hamburgo', Wien: 'Вена|Viena', München: 'Мюнхен|Múnich', Köln: 'Кёльн|Colonia|Cologne',
  'Frankfurt am Main': 'Франкфурт-на-Майне|Fráncfort', Düsseldorf: 'Дюссельдорф', Stuttgart: 'Штутгарт', Essen: 'Эссен', Dortmund: 'Дортмунд',
  Dresden: 'Дрезден|Dresde', Bremen: 'Бремен', Hannover: 'Ганновер|Hanover', Leipzig: 'Лейпциг', Nürnberg: 'Нюрнберг|Núremberg|Nuremberg',
  Duisburg: 'Дуйсбург', Bochum: 'Бохум', Bonn: 'Бонн', Münster: 'Мюнстер', Karlsruhe: 'Карлсруэ', Mannheim: 'Мангейм|Маннхайм', Augsburg: 'Аугсбург|Augsburgo',
  Wiesbaden: 'Висбаден', Aachen: 'Ахен|Aquisgrán', Kiel: 'Киль', Magdeburg: 'Магдебург|Magdeburgo', 'Freiburg': 'Фрайбург|Friburgo', Mainz: 'Майнц|Maguncia',
  Heidelberg: 'Гейдельберг|Хайдельберг', Regensburg: 'Регенсбург|Ratisbona', Ulm: 'Ульм', Kassel: 'Кассель', Potsdam: 'Потсдам', Erfurt: 'Эрфурт', Rostock: 'Росток',
  Lübeck: 'Любек', Konstanz: 'Констанц|Constanza', Passau: 'Пассау', Ingolstadt: 'Ингольштадт', Würzburg: 'Вюрцбург|Wurzburgo',
  Graz: 'Грац', Linz: 'Линц', Salzburg: 'Зальцбург|Salzburgo', Innsbruck: 'Инсбрук', Klagenfurt: 'Клагенфурт', Villach: 'Филлах', Wels: 'Вельс', Dornbirn: 'Дорнбирн', Bregenz: 'Брегенц',
  'St. Pölten': 'Санкт-Пёльтен', Zürich: 'Цюрих|Zúrich', Genf: 'Женева|Ginebra|Geneva', Basel: 'Базель|Basilea', Bern: 'Берн|Berna', Lausanne: 'Лозанна|Lausana', Luzern: 'Люцерн|Lucerna|Lucerne', 'St. Gallen': 'Санкт-Галлен', Winterthur: 'Винтертур',
  Madrid: 'Мадрид', Barcelona: 'Барселона', Valencia: 'Валенсия', Sevilla: 'Севилья|Seville', Málaga: 'Малага', Bilbao: 'Бильбао', Zaragoza: 'Сарагоса|Saragossa', Alicante: 'Аликанте', 'Palma de Mallorca': 'Пальма-де-Мальорка', Palma: 'Пальма',
  London: 'Лондон|Londres', Paris: 'Париж|París', Rom: 'Рим|Roma|Rome', Mailand: 'Милан|Milán|Milan', Venedig: 'Венеция|Venecia|Venice', Prag: 'Прага|Praga|Prague', Warschau: 'Варшава|Varsovia|Warsaw', Budapest: 'Будапешт', Bratislava: 'Братислава', Preßburg: 'Братислава|Bratislava',
  Brüssel: 'Брюссель|Bruselas|Brussels', Amsterdam: 'Амстердам|Ámsterdam', Kopenhagen: 'Копенгаген|Copenhague|Copenhagen', Stockholm: 'Стокгольм|Estocolmo', Oslo: 'Осло', Helsinki: 'Хельсинки', Lissabon: 'Лиссабон|Lisboa|Lisbon', Athen: 'Афины|Atenas|Athens',
  Istanbul: 'Стамбул|Estambul', Moskau: 'Москва|Moscú|Moscow', 'Sankt Petersburg': 'Санкт-Петербург|San Petersburgo', Kiew: 'Киев|Киів|Kyiv', Minsk: 'Минск', Riga: 'Рига', Vilnius: 'Вильнюс', Tallinn: 'Таллин|Таллинн', Belgrad: 'Белград|Belgrado|Belgrade', Zagreb: 'Загреб', Ljubljana: 'Любляна|Liubliana', Laibach: 'Любляна|Liubliana', Sofia: 'София|Sofía', Bukarest: 'Бухарест|Bucarest|Bucharest', Luxemburg: 'Люксембург|Luxemburgo|Luxembourg', Dublin: 'Дублин|Dublín', Chisinau: 'Кишинёв',
};

const PAIRS = [['шт', 'st'], ['шп', 'sp'], ['кс', 'x'], ['ай', 'ei'], ['ей', 'ei'], ['ой', 'eu'], ['оу', 'au'], ['ау', 'au']];
const LETTERS = {
  а: 'a', б: 'b', в: 'w', г: 'g', д: 'd', е: 'e', ё: 'o', ж: 'sch', з: 's', и: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't',
  у: 'u', ф: 'f', х: 'ch', ц: 'z', ч: 'tsch', ш: 'sch', щ: 'sch', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'u', я: 'ja',
};

/** „Дармштадт“ -> „darmstadt“, so gut es geht */
function transliterate(text) {
  let s = text.toLowerCase();
  for (const [from, to] of PAIRS) s = s.replaceAll(from, to);
  return s.replace(/[а-яё]/g, (c) => LETTERS[c]);
}

const aliasesOf = (name) => (Object.hasOwn(ALIASES, name) ? ALIASES[name].split('|') : []);

module.exports = { aliasesOf, transliterate, ALIASES };
