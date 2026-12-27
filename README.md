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
   - **Kniffel** – fünf Würfel, drei Würfe, 13 Felder: Pasch, Straße, Volles
     Haus, Fünfling und Bonus ab 63 Punkten.
   - **Schach** – mit allen Regeln (Rochade, en passant, Umwandlung, Patt,
     Stellungswiederholung, 50 Züge). Mögliche Züge werden angezeigt.
   - **Mühle** – setzen, ziehen und mit drei Steinen springen.
4. **Swipe** die Karte (oder nutze die Buttons bzw. ← / →):
   - **Links** – weiter zur nächsten Person.
   - **Rechts** – Like. Die andere Person erfährt davon nichts. Swipt sie auch nach
     rechts: **Match** – beide Kameras gehen an.
5. Außerdem: Chat, Stummschalten, Kamera aus/an nach dem Match, Person melden.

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

**Für den Play Store** braucht es noch einen signierten Release-Build (Android Studio:
*Build → Generate Signed App Bundle*) und einen Server mit HTTPS und TURN (siehe unten).

## Konfiguration

| Variable           | Standard                   | Wofür                                             |
| ------------------ | -------------------------- | ------------------------------------------------- |
| `PORT`             | `3000`                     | Port des Servers                                  |
| `ICE_SERVERS`      | Google-STUN                | JSON-Liste von STUN/TURN-Servern für WebRTC       |
| `SKIP_COOLDOWN_MS` | `600000` (10 Min.)         | Wie lange man jemanden nach „weiter“ nicht wieder trifft |
| `LILY_SERVER`      | dieser PC, Port 3000       | Nur beim Bauen der Android-App: Server-Adresse, die in die App kommt |

## Für echte Nutzer im Internet

- **HTTPS ist Pflicht.** Browser erlauben Mikrofon und Kamera nur über HTTPS
  (oder auf `localhost`). Zum Testen auf dem Handy im WLAN z. B. einen Tunnel wie
  `cloudflared` oder `ngrok` nutzen.
- **TURN-Server.** STUN allein reicht oft nicht, wenn Leute hinter strengen
  Routern oder im Mobilfunk sind. Einen TURN-Server (z. B. coturn oder einen
  Anbieter) eintragen:
  `ICE_SERVERS='[{"urls":"turn:turn.example.com:3478","username":"…","credential":"…"}]'`
- Der Server hält alles im Speicher. Für mehrere Server-Instanzen bräuchte es
  z. B. Redis für Warteschlange und Räume.

## Aufbau

```
server/
  index.js          HTTP + WebSocket (Express, ws), liefert public/ aus
  lobby.js          Warteschlange, Matching nach Vorlieben, Swipes, Weiterleitung
  games/            Spiel-Logik auf dem Server (niemand sieht fremde Karten)
    cards.js        Kartenduell
    questions.js    Fragen
    thisorthat.js   Dies oder Das
    whoami.js       Wer bin ich?
    dice.js         Kniffel
    chess.js        Schach
    mill.js         Mühle
android/            Android-App (Capacitor), Icon und Berechtigungen
  app/src/main/java/de/lily/app/
    CallService*.java       hält Gespräche im Hintergrund am Leben
    LocalNetworkPlugin.java Erlaubnis fürs lokale Netz (Android 17+)
    AudioRoutePlugin.java   Erlaubnis fürs Bluetooth-Headset (Android 12+)
    AppSettingsPlugin.java  öffnet die Android-Einstellungen von lily
scripts/android.mjs Baut die App und trägt die Server-Adresse ein
capacitor.config.json
public/
  index.html        Start, Suche, Anruf, Overlays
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
  js/games/         Oberfläche von Wer bin ich?, Kniffel, Schach und Mühle
  js/profile.js     Prompts schreiben (Startseite) und anzeigen (Anruf)
test/               Tests für Matching und Spiele (node:test)
```

**Wie „erst Stimme, dann Kamera“ technisch funktioniert:** Beim Verbindungsaufbau
wird neben Audio schon ein leerer Video-Kanal ausgehandelt – aber ohne Kamera.
Die Kamera wird erst nach dem Match per `replaceTrack()` eingesetzt. Vorher wird
also nie ein Bild gesendet, und die Kamera-Lampe bleibt aus. Das Match selbst
entscheidet der Server: nur wenn beide geliked haben, bekommen beide das Signal.

**Prompts:** Sie liegen nur im Browser bzw. in der App (`localStorage`) und gehen beim
Beitreten an den Server, der sie kürzt, säubert und nur an die verbundene Person
weitergibt. Wird jemand gemeldet, stehen die Prompts mit in der Meldung im Server-Log.
Neue Vorschläge kommen in `public/js/profile.js` (`PROMPTS`), neue Fragen in
`server/games/questions.js` (`CATEGORIES`), neue Figuren für „Wer bin ich?“ in
`server/games/whoami.js` (`CATEGORIES`).

**Spiele:** Die Regeln laufen nur auf dem Server. Er prüft jeden Zug und schickt
jeder Person nur, was sie sehen darf – die eigene Figur bei „Wer bin ich?“ also erst,
wenn sie erraten ist. Wer ein Spiel startet, beginnt.

## Ideen für danach

- Konten und gespeicherte Matches, damit man sich wiederfinden kann
- Moderation: Meldungen speichern und auswerten, Sperren
- Weitere Spiele (z. B. Zeichnen & Raten, Wahrheit oder Pflicht light)
- Filter nach Alter und Entfernung
