# lily

**Erst die Stimme. Dann das Gesicht.**

lily ist eine Mischung aus Zufalls-Videochat und Dating-App: Du wirst mit einer
fremden Person verbunden – aber der Bildschirm bleibt schwarz, ihr hört nur eure
Stimmen. Ihr könnt zusammen Karten spielen, euch Fragen stellen und euch
kennenlernen. Erst wenn **beide** nach rechts swipen, gehen die Kameras an.

## So funktioniert's

1. Vorname, Alter (18+), wer du bist und wen du kennenlernen möchtest eingeben.
   Freiwillig dazu: bis zu sechs **Prompts** wie „Über mich“, „Das mag ich“ oder
   „Zwei Wahrheiten, eine Lüge“ – auch mit eigener Überschrift.
2. lily verbindet dich mit einer passenden Person – nur Stimme, schwarzer Bildschirm
   mit einer leuchtenden Form, die auf die Stimme reagiert.
3. Im Tab **Profil** liest du während des Gesprächs, was die andere Person über sich
   geschrieben hat. Unter **Spiele** könnt ihr zusammen spielen:
   - **Kartenduell** – Ablegespiel für zwei: gleiche Farbe oder Zahl ablegen,
     mit Aussetzen, Richtungswechsel, +2, Farbwahl und +4.
   - **Fragen** – 100 Fragen in sieben Themen (Allgemein, Kennenlernen, Freizeit &
     Reisen, Was wäre wenn, Beziehung & Zukunft, Tiefgründig, Flirty). Abwechselnd
     eine aussuchen, zufällig ziehen oder selbst schreiben.
   - **Wer bin ich?** – jeder gibt der anderen Person heimlich eine Figur (selbst
     geschrieben oder ausgelost). Gefragt wird laut, die andere Person tippt auf Ja,
     Nein oder Erraten. Bei Nein wechselt die Reihe.
   - **Dies oder Das** – beide wählen heimlich, dann wird aufgedeckt. Am Ende seht
     ihr, wie oft ihr gleich gewählt habt.
   - **Würfelpoker** – fünf Würfel, drei Würfe, 13 Felder: Pasch, Straße, Volles
     Haus, Fünfling und Bonus ab 63 Punkten.
   - **Schach** – mit allen Regeln (Rochade, en passant, Umwandlung, Patt,
     Stellungswiederholung, 50 Züge). Mögliche Züge werden angezeigt.
   - **Mühle** – setzen, ziehen und mit drei Steinen springen.
4. **Swipe** die Karte (oder nutze die Buttons bzw. ← / →):
   - **Links** – weiter zur nächsten Person.
   - **Rechts** – Like. Die andere Person sieht sofort, dass du sie magst und wartest.
     Swipt sie auch nach rechts: **Match** – beide Kameras gehen an.
   - **Nach dem Match noch einmal rechts** – der Chat bleibt gespeichert, und die nächste
     Person kommt. Behält die andere Person ihn auch, könnt ihr euch unter „Chats“
     weiter schreiben, auch mit Sprachnachrichten und GIFs. **Links** – nächste Person, ohne Chat.
5. Außerdem: Chat, Stummschalten, Kamera aus/an nach dem Match, Person melden oder
   blockieren (auch noch direkt nach dem Gespräch).

## Starten

Voraussetzung: [Node.js](https://nodejs.org) 18 oder neuer.

```bash
npm install
npm start
```

Dann <http://localhost:3000> in **zwei** Browserfenstern öffnen (z. B. eins normal,
eins privat) und mit zwei passenden Profilen beitreten.

**Demo-Modus ohne Mikrofon/Kamera:** <http://localhost:3000/?demo> nutzt einen Testton
statt des Mikrofons und eine gezeichnete Kamera. Praktisch zum Ausprobieren auf
einem Rechner.

**Tests:** `npm test`

## Android-App

Die Android-App liegt in `android/` und wird mit [Capacitor](https://capacitorjs.com)
aus derselben Web-App gebaut. Sie ist eine echte App mit eigenem Icon, die Mikrofon
und Kamera über Android-Berechtigungen anfragt. Der **Server läuft weiterhin
separat** (`npm start`), die App verbindet sich mit ihm.

Voraussetzungen: Node.js 24+ (für die Capacitor-Werkzeuge; der Server selbst läuft
ab Node 18), Android Studio (mit Android SDK) und JDK 21.

```bash
npm install
npm run android:sync      # Web-Dateien aus public/ in die App kopieren
npm run android:run       # bauen und auf Handy/Emulator starten
npm run android:open      # Projekt in Android Studio öffnen
npm run android:apk       # nur die APK bauen
```

Die fertige APK liegt danach in `android/app/build/outputs/apk/debug/app-debug.apk`.
Du kannst sie aufs Handy kopieren und installieren (Installation aus unbekannten
Quellen erlauben).

Für `android:apk` muss `JAVA_HOME` auf ein JDK 21 zeigen, z. B. in PowerShell:
`$env:JAVA_HOME = 'C:\Program Files\Eclipse Adoptium\jdk-21…'`. Der erste Build lädt
einige hundert MB (Gradle, Android-Bibliotheken). Bricht der Download ab, den
Befehl einfach noch einmal starten – Gradle macht dort weiter.

**Server-Adresse:** Die `android:…`-Befehle bauen die Adresse des Servers fest in die
App ein, auf dem Handy muss niemand etwas eintippen:

- Ohne weitere Angabe ist es die Adresse deines PCs im WLAN mit Port 3000. Handy und
  Emulator erreichen ihn so beide. Das Handy muss im selben WLAN sein und die
  Windows-Firewall Port 3000 erlauben.
- Für echte Nutzer die HTTPS-Adresse deines Servers im Internet angeben, z. B. in
  PowerShell: `$env:LILY_SERVER = 'https://lily.example.de'; npm run android:apk`

Hat dein PC später eine andere IP, entweder neu bauen oder die Adresse in der App
ändern: unten auf dem Startbildschirm im Bereich **Server**. Ein leeres Feld setzt sie
auf die eingebaute Adresse zurück.

Nach Änderungen an `public/` immer `npm run android:sync` ausführen, sonst hat die
App noch die alten Dateien.

**Was die App fragt** (jeweils nur einmal):

| Abfrage | Wann | Wofür |
| --- | --- | --- |
| Mikrofon | „Mikrofon an & loslegen“ | Sprachanruf |
| Kamera | beim ersten Match | Video nach beidseitigem Swipe |
| Geräte in der Nähe | beim Verbinden, nur Android 17+ und nur bei einer Server-Adresse im eigenen Netz (PC, WLAN, Emulator) | Android 17 sperrt Apps sonst den Zugriff aufs lokale Netz. Mit einem Server im Internet kommt die Abfrage nicht. |
| Benachrichtigungen | beim ersten Gespräch | Hinweis „Gespräch läuft“ (siehe unten) |
| Bluetooth-Geräte | vor dem ersten Gespräch, nur Android 12+ und nur wenn gerade ein Bluetooth-Gerät für Ton verbunden ist | Das Gespräch läuft über das Headset statt über den Lautsprecher |

Hat jemand das Mikrofon dauerhaft abgelehnt, fragt Android nicht mehr. Dann zeigt lily
einen Knopf, der direkt die Android-Einstellungen der App öffnet.

**Verhalten auf dem Handy:**

- Wechselst du während eines Gesprächs in eine andere App, läuft es weiter. Android
  zeigt dann „Gespräch mit … läuft“ – ein Tipp darauf führt zurück. Ohne diesen
  Vordergrund-Dienst würde Android die App nach kurzer Zeit einfrieren und das
  Gespräch abbrechen.
- Die **Zurück-Taste** beendet kein Gespräch: Im Anruf zeigt sie nur einen Hinweis,
  in der Suche bricht sie die Suche ab, auf dem Startbildschirm schließt sie die App.
- Während eines Gesprächs bleibt der Bildschirm an.
- Die App bleibt im Hochformat (auf Tablets darf Android das ab Version 16 übergehen).
- Fällt das WLAN aus, merkt die App das in unter einer Minute und
  verbindet sich von selbst neu, sobald der Server wieder erreichbar ist.
- Profil und Prompts bleiben auf dem Handy und landen in keinem Google-Backup.
- lily braucht Android 8 oder neuer und „Android System WebView“ ab Version 108
  (Ende 2022). Ist sie älter, erklärt eine Hinweisseite, was zu aktualisieren ist.

### Für den Play Store

```powershell
npm run android:store
```

Das baut `store/lily.aab` zum Hochladen und dieselbe App als `store/lily-store-test.apk` zum
Ausprobieren. Die Store-Fassung kennt nur den Server im Internet, erlaubt nur https und zeigt
weder Server-Feld noch Demo-Modus. Was in der Play Console zu tun ist, steht in
[store/ANLEITUNG.md](store/ANLEITUNG.md).

Beim ersten Mal entsteht der Signaturschlüssel in `lily-schluessel` im Benutzerordner (anderer
Ort: `LILY_KEYS`). Er liegt absichtlich nicht im Projekt. **Unbedingt sichern.**

## Konfiguration

| Variable           | Standard                   | Wofür                                             |
| ------------------ | -------------------------- | ------------------------------------------------- |
| `PORT`             | `3000`                     | Port des Servers                                  |
| `TURN_KEY_ID`, `TURN_KEY_API_TOKEN` | –         | Schlüssel für TURN von Cloudflare. lily holt sich damit jede Stunde neue Zugangsdaten |
| `ICE_SERVERS`      | Google-STUN                | Statt Cloudflare: eigene JSON-Liste von STUN/TURN-Servern |
| `RELAY_ONLY`       | aus                        | `1`: Gespräche laufen nur über TURN, niemand sieht die IP-Adresse der anderen Person. Ohne TURN hat es keine Wirkung |
| `OPERATOR_NAME`, `OPERATOR_ADDRESS`, `CONTACT_EMAIL` | – | Angaben für Impressum, Datenschutz, Regeln und Kinderschutz. Zeilen der Anschrift mit `\|` trennen |
| `ADMIN_PASSWORD`   | –                          | Passwort für `/moderation`, mindestens 12 Zeichen. Ohne gibt es die Seite nicht |
| `DATA_DIR`         | –                          | Ordner, in dem Konten, Meldungen, Sperren und noch nicht zugestellte Nachrichten liegen (braucht Node 22.13 oder neuer). Ohne sind sie nach einem Neustart weg |
| `FIREBASE_PROJECT_ID` | –                       | Schaltet die Anmeldung ein: erst Google, Apple oder E-Mail, danach eine per SMS bestätigte Handynummer. Beides braucht jedes Konto, dafür muss Firebase im Tarif Blaze laufen (braucht Node 22.13 oder neuer). Ohne geht lily ohne Anmeldung, praktisch zu Hause |
| `BREVO_API_KEY`    | –                          | Verschickt E-Mails über [Brevo](https://www.brevo.com). Zusammen mit `CONTACT_EMAIL` erscheint „Mit E-Mail anmelden“, siehe „Anmeldung“ |
| `APPLE_LOGIN`      | aus                        | `1` zeigt „Mit Apple anmelden“. Erst eintragen, wenn Apple eingerichtet ist, siehe „Anmeldung“ |
| `REVIEW_PASSWORD_1`, `REVIEW_PASSWORD_2` | – | Passwörter für die Prüfer von Google Play, je mindestens 12 Zeichen, siehe „Anmeldung“ |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID` | – | Swipe-Limit (20 neue Leute am Tag) und Abo, siehe „Abo mit Stripe“. Fehlt eines davon, `BREVO_API_KEY` oder die Anmeldung, ist alles gratis |
| `SKIP_COOLDOWN_MS` | `600000` (10 Min.)         | Wie lange man jemanden nach „weiter“ nicht wieder trifft |
| `LILY_SERVER`      | dieser PC, Port 3000       | Nur beim Bauen der Android-App: Server-Adresse, die in die App kommt |

## Sprachen

lily gibt es auf Deutsch, Englisch, Spanisch und Russisch. Beim ersten Start gilt die Sprache des Geräts, sonst Englisch. Umstellen geht unter „Profil“.

- Im Programm steht immer der deutsche Text: `t('Abbrechen')` oder `` t`${name} ist dran` ``. Die Übersetzungen liegen in `public/js/lang/`. Fehlt dort etwas, bleibt es deutsch, und `test/lang.test.js` schlägt an.
- Der Server schickt Fragen, Begriffe und Fehler auf Deutsch, jedes Gerät übersetzt sie selbst. So können zwei Leute mit verschiedenen Sprachen zusammen spielen.
- Die Rechtsseiten liegen in `server/pages/en`, `es` und `ru`. Verbindlich ist die deutsche Fassung. Änderst du sie, ändere die anderen mit.
- Nur auf Deutsch gibt es AGB, Widerruf, Kündigung, die Kaufbestätigung und die Moderationsseite.

## Anmeldung

Google ist mit `FIREBASE_PROJECT_ID` an. Die anderen beiden erscheinen erst, wenn sie eingerichtet sind:

- **E-Mail:** Konto bei Brevo anlegen, `CONTACT_EMAIL` dort als Absender bestätigen und den
  API-Schlüssel als `BREVO_API_KEY` bei Render eintragen. lily schickt einen Code mit 6 Ziffern.
  Das sind höchstens 200 am Tag (`server/mailcodes.js`), weil Brevo kostenlos nur 300 verschickt.
- **Apple:** braucht das Apple Developer Program (99 Dollar im Jahr). Dort eine App-ID und eine
  Services-ID mit „Sign in with Apple“ anlegen, als Rückkehradresse
  `https://<firebase-projekt>.firebaseapp.com/__/auth/handler` und einen Schlüssel dazu. Alles in
  Firebase unter Authentication → Anmeldemethode → Apple eintragen, danach `APPLE_LOGIN=1` bei Render.
- **Prüfer von Google Play:** legen keine Konten an und bekommen keine SMS. Für sie gibt es die
  Benutzernamen `reviewer1` und `reviewer2` (`server/review.js`). Sie gelten nur, solange
  `REVIEW_PASSWORD_1` und `REVIEW_PASSWORD_2` eingetragen sind. Dann steht im Anmeldefenster
  „Zugang für App-Prüfer“.

## Abo mit Stripe

Erst alles im Testmodus von Stripe einrichten, dann dasselbe noch einmal mit den echten Schlüsseln.

1. **Produkt** anlegen: „lily unbegrenzt“, 4,99 € im Monat, wiederkehrend. Die Preis-ID (`price_…`)
   ist `STRIPE_PRICE_ID`. Betrag und Zeitraum müssen zu `server/billing.js` und `public/index.html`
   passen, sonst verkauft lily nichts.
2. **Kundenportal** einschalten (Einstellungen → Billing → Kundenportal): Kündigen zum Ende des
   Zeitraums und Zahlungsmethode ändern erlauben.
3. **Webhook** auf `https://<adresse>/stripe` mit `checkout.session.completed`,
   `customer.subscription.created`, `customer.subscription.updated` und
   `customer.subscription.deleted`. Das Signatur-Geheimnis (`whsec_…`) ist `STRIPE_WEBHOOK_SECRET`.
4. Den **geheimen Schlüssel** (`sk_…`) als `STRIPE_SECRET_KEY` eintragen. Am besten einen
   eingeschränkten (`rk_…`) mit Schreibrecht nur für Customers, Checkout Sessions, Subscriptions und
   Customer Portal und Leserecht für Prices.
5. **E-Mails**: Bei <https://www.brevo.com> `CONTACT_EMAIL` als Absender bestätigen und einen API-Schlüssel
   als `BREVO_API_KEY` eintragen. Ohne ihn verkauft lily nichts, weil Vertrag, Widerruf und Kündigung per
   E-Mail bestätigt werden müssen. `OPERATOR_PHONE` ist die Telefonnummer für AGB und Widerrufsbelehrung.

Widerrufe und Kündigungen von `/widerrufen` und `/kuendigen` kommen als E-Mail an `CONTACT_EMAIL`. Führ sie
zeitnah bei Stripe aus: beim Widerruf Abo sofort beenden und die Zahlung erstatten.

Alle Werte nur bei Render eintragen, nie ins Repo.

Ausprobieren auf dem eigenen Computer: Test-Schlüssel (`sk_test_…`) und Preis-ID in `.env` eintragen,
dann `npm run abo:lokal`. Einen Webhook braucht es dafür nicht.

## Server ins Internet bringen

Browser und Handys erlauben Mikrofon und Kamera nur über HTTPS. Am einfachsten geht das
mit zwei Anbietern: **Render** lässt den Server laufen (mit HTTPS und eigener Adresse),
**Cloudflare** stellt den TURN-Dienst. Der reicht Ton und Bild weiter, wenn sich zwei
Handys nicht direkt erreichen, zum Beispiel im Mobilfunk. Mithören kann er nicht, die
Gespräche sind verschlüsselt.

**1. TURN-Schlüssel bei Cloudflare**

1. Auf <https://dash.cloudflare.com> ein Konto anlegen. Cloudflare verlangt dafür eine
   Zahlungsart, auch wenn nichts fällig wird.
2. Links **Realtime → TURN Server** öffnen und einen Schlüssel erstellen.
3. Schlüssel-ID und API-Token (das Geheimnis) notieren. Den Token zeigt Cloudflare nur
   einmal und versteckt ihn hinter Punkten, deshalb das Kopier-Symbol benutzen. Er ist
   110 Zeichen lang und beginnt mit `k1`. Er gehört nie in den Code oder auf GitHub.

**2. Server bei Render**

1. Auf <https://dashboard.render.com> mit dem GitHub-Konto anmelden, dem lily gehört.
2. **New → Blueprint** wählen und unten bei **Public Git Repository** die Adresse des Repos
   eintragen. Render liest dann `render.yaml`.
3. Bei `TURN_KEY_ID` und `TURN_KEY_API_TOKEN` die Werte aus Schritt 1 eintragen.
4. **Deploy Blueprint** drücken. Danach zeigt Render die Adresse
   (`https://….onrender.com`).

Im Log steht „mit TURN, IP-Adressen verborgen“, wenn alles passt. Steht dort „nur STUN“,
fehlt ein Wert. Bei „Cloudflare antwortet mit 401“ ist einer falsch. Ändern kann man sie
bei Render unter *Environment*.

**3. App auf die neue Adresse umstellen** (PowerShell)

```powershell
$env:LILY_SERVER = 'https://lily-dating.onrender.com'; npm run android:apk
```

**Gut zu wissen**

- lily läuft unter <https://lily-dating.onrender.com>. Einen neuen Stand von `main` bringt
  bei Render **Manual Deploy → Deploy latest commit** online. Von selbst geht das erst,
  wenn das GitHub-Konto bei Render verbunden ist. Laufende Gespräche brechen dabei ab, die
  Leute landen wieder in der Suche.
- lily läuft bei Render auf dem bezahlten Plan `0.5c-512mb` mit 1 GB Festplatte unter
  `/data`. Der Server schläft dadurch nicht mehr ein. Mit Festplatte ist er bei jedem neuen
  Stand kurz nicht erreichbar, weil Render den alten erst beendet.
- Bei Cloudflare sind 1.000 GB im Monat frei, danach kostet jedes GB 0,05 Dollar
  (Stand Dezember 2026).
- Der Server hält alles im Speicher, also nur **eine** Instanz laufen lassen. Dauerhaft
  gespeichert werden nur Konten, Meldungen, Sperren und noch nicht zugestellte Nachrichten, und das nur mit `DATA_DIR` (bei Render:
  bezahlter Plan mit Festplatte, siehe `render.yaml`).
- Vor dem Start mit Fremden bei Render `OPERATOR_NAME`, `OPERATOR_ADDRESS`, `CONTACT_EMAIL`
  und `ADMIN_PASSWORD` eintragen.

**Was den Server schützt:** Kaputte Nachrichten beenden ihn nicht, wer ihn mit Nachrichten
flutet, wird getrennt, TURN-Zugangsdaten bekommen nur zwei gerade verbundene Personen, und
Sicherheits-Header verhindern fremde Skripte und das Einbetten in andere Seiten.

## Sicherheit für die Leute

- **Zustimmung:** Beim ersten Start fragt lily nach Mindestalter, Regeln und der Nutzung von
  Geschlecht und Vorlieben. Ändern sich die Texte wesentlich, `CONSENT_VERSION` in
  `public/js/safety.js` erhöhen, dann fragt lily erneut.
- **Blockieren:** Jedes Gerät hat eine Kennung, der Server kennt nur ihren Hash. Die Liste der
  Blockierten liegt auf dem eigenen Gerät, mit Kürzeln, die für jeden anders sind.
- **Melden:** Meldungen landen unter `/moderation`, dort kann man Leute sperren. Melden drei
  verschiedene Geräte dieselbe Person innerhalb einer Woche, ist sie einen Tag gesperrt.
- **Texte:** Datenschutz, Regeln, Kinderschutz und Impressum liegen in `server/pages/`.

## Aufbau

```
server/
  index.js          HTTP + WebSocket (Express, ws), liefert public/ aus
  lobby.js          Warteschlange, Matching nach Vorlieben, Swipes, Weiterleitung
  ice.js            STUN/TURN-Server, holt Zugangsdaten bei Cloudflare
  mailbox.js        Wartende Nachrichten auf der Festplatte (SQLite)
  moderation.js     Meldungen, Rückmeldungen und Sperren
  pages.js, pages/  Datenschutz, Regeln, Kinderschutz, Impressum, Meldungen bearbeiten
  games/            Spiel-Logik auf dem Server (niemand sieht fremde Karten)
    cards.js        Kartenduell
    questions.js    Fragen
    thisorthat.js   Dies oder Das
    whoami.js       Wer bin ich?
    dice.js         Würfelpoker
    chess.js        Schach
    mill.js         Mühle
android/            Android-App (Capacitor), Icon und Berechtigungen
  app/src/main/java/de/lily/app/
    CallService*.java       hält Gespräche im Hintergrund am Leben
    LocalNetworkPlugin.java Erlaubnis fürs lokale Netz (Android 17+)
    AudioRoutePlugin.java   Erlaubnis fürs Bluetooth-Headset (Android 12+)
    SignInPlugin.java       Anmeldung mit Google, Apple und SMS-Code
    AppSettingsPlugin.java  Android-Einstellungen von lily, Kennung fürs Blockieren
  app/src/release/          Unterschiede der Store-Fassung
store/              Texte, Bilder und Anleitung für den Play Store
render.yaml         Bauplan für den Server im Internet (Render)
scripts/android.mjs Baut die App und trägt die Server-Adresse ein
capacitor.config.json
public/
  index.html        Suche, Chats, Profil, Anruf, Overlays
  app-config.js     Server-Adresse der App (hier leer, kommt beim Bauen hinein)
  error.html        Hinweis in der App, wenn der eingebaute Browser zu alt ist
  css/style.css
  js/app.js         Ablauf der App
  js/rtc.js         WebRTC-Verbindung
  js/media.js       Mikrofon, Kamera, Demo-Modus
  js/server.js      Server-Adresse (im Browser automatisch, in der App einstellbar)
  js/native.js      Brücke zur Android-App (im Browser ohne Wirkung)
  js/visualizer.js  Stimm-Visualisierung
  js/swipe.js       Swipe-Geste
  js/games.js       Spiele-Oberfläche (Auswahl, Kartenduell, Fragen, Dies oder Das)
  js/games/         Oberfläche von Wer bin ich?, Würfelpoker, Schach und Mühle
  js/safety.js      Zustimmung, Melden, Blockieren, Daten löschen
  js/profile.js     Prompts schreiben und aufnehmen (Profil) und anzeigen (Anruf)
  js/chats.js       Gespeicherte Chats mit Text, GIFs und Sprachnachrichten
  js/voice.js       Aufnehmen und Abspielen
  js/phone.js       Telefonnummer im Chat schicken
  js/clips.js       Speicher für Aufnahmen (IndexedDB)
  js/gifs.js        Auswahl für Sticker und GIFs, eingebaute GIFs
  js/stickers.js    Lily-Sticker (SVG)
  js/images.js      Eigene Bilder als Sticker
  js/reactions.js   Schnelle Smileys
test/               Tests für Matching, Spiele und Server (node:test)
```

**Wie „erst Stimme, dann Kamera“ technisch funktioniert:** Beim Verbindungsaufbau
wird neben Audio schon ein leerer Video-Kanal ausgehandelt – aber ohne Kamera.
Die Kamera wird erst nach dem Match per `replaceTrack()` eingesetzt. Vorher wird
also nie ein Bild gesendet, und die Kamera-Lampe bleibt aus. Das Match selbst
entscheidet der Server: nur wenn beide geliked haben, bekommen beide das Signal.

**Prompts:** Sie liegen nur im Browser bzw. in der App (`localStorage`) und gehen beim
Beitreten an den Server, der sie kürzt, säubert und nur an die verbundene Person
weitergibt. Wird jemand gemeldet, stehen die Prompts mit in der Meldung.
Neue Vorschläge kommen in `public/js/profile.js` (`PROMPTS`), neue Fragen in
`server/games/questions.js` (`CATEGORIES`), neue Figuren für „Wer bin ich?“ in
`server/games/whoami.js` (`CATEGORIES`).

**Standort und Umkreis:** Die Karte (`public/js/map.js`) zeichnet lily selbst aus
den freien Daten von [OpenFreeMap](https://openfreemap.org). Farben und Beschriftung stehen in
`mapstyle.js`, `maptile.js` liest das Datenformat. OpenFreeMap ist kostenlos und auch für
kommerzielle Apps erlaubt, gibt aber keine Garantie. Der Standort wird schon auf dem
Gerät auf etwa einen Kilometer gerundet. Die Ortssuche läuft auf dem eigenen Server (`server/places.js`,
`server/data/orte.tsv`). Verbunden wird nur, wenn die Entfernung in beide Umkreise passt.
Die andere Person sieht nur eine gerundete Entfernung. Die Ortsliste stammt von
[GeoNames](https://www.geonames.org) (CC BY 4.0, gekürzt und teils eingedeutscht) und
lässt sich mit `scripts/orte.js` neu bauen.

**Aufnahmen und GIFs:** Aufnahmen liegen in IndexedDB. Die aus dem Profil gehen einmal je
Verbindung an den Server, die andere Person lädt sie erst beim Antippen. Sprachnachrichten
und andere Nachrichten hält der Server fest, bis sie zugestellt sind, mit `DATA_DIR` auch
über einen Neustart (`server/mailbox.js`). Eigene Sticker werden
auf dem Gerät verkleinert und erst nach dem Match verschickt. Im GIF-Fenster gibt es immer
eingebaute GIFs (`public/js/gifs.js`). Für GIPHY trägst du bei Render unter **Environment**
einen Schlüssel als `GIPHY_API_KEY` ein. Den gibt es kostenlos auf
<https://developers.giphy.com/dashboard/> (Typ „API“). Er ist auf 100 Suchen pro Stunde für alle
zusammen begrenzt, für mehr muss man bei GIPHY einen Produktionsschlüssel beantragen. Die
Geräte suchen direkt bei GIPHY, deshalb ist der Schlüssel im Browser sichtbar.

**Spiele:** Die Regeln laufen nur auf dem Server. Er prüft jeden Zug und schickt
jeder Person nur, was sie sehen darf – die eigene Figur bei „Wer bin ich?“ also erst,
wenn sie erraten ist. Wer ein Spiel startet, beginnt.

## Ideen für danach

- Konten und gespeicherte Matches, damit man sich wiederfinden kann
- Moderation: Meldungen speichern und auswerten, Sperren
- Weitere Spiele (z. B. Zeichnen & Raten, Wahrheit oder Pflicht light)
- Filter nach Alter
