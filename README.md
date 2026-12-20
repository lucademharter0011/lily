# lily

**Erst die Stimme. Dann das Gesicht.**

lily ist eine Mischung aus Zufalls-Videochat und Dating-App: Du wirst mit einer
fremden Person verbunden – aber der Bildschirm bleibt schwarz, ihr hört nur eure
Stimmen. Ihr könnt zusammen Karten spielen, euch Fragen stellen und euch
kennenlernen. Erst wenn **beide** nach rechts swipen, gehen die Kameras an.

## So funktioniert's

1. Vorname, Alter (18+), wer du bist und wen du kennenlernen möchtest eingeben.
2. lily verbindet dich mit einer passenden Person – nur Stimme, schwarzer Bildschirm
   mit einer leuchtenden Form, die auf die Stimme reagiert.
3. Während ihr redet, könnt ihr spielen:
   - **Kartenduell** – Ablegespiel für zwei: gleiche Farbe oder Zahl ablegen,
     mit Aussetzen, Richtungswechsel, +2, Farbwahl und +4.
   - **Fragen** – abwechselnd Fragekarten ziehen (Kennenlernen, Tiefgründig, Flirty)
     oder eigene Fragen stellen.
   - **Dies oder Das** – beide wählen heimlich, dann wird aufgedeckt. Am Ende seht
     ihr, wie oft ihr gleich gewählt habt.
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

## Konfiguration

| Variable           | Standard                   | Wofür                                             |
| ------------------ | -------------------------- | ------------------------------------------------- |
| `PORT`             | `3000`                     | Port des Servers                                  |
| `ICE_SERVERS`      | Google-STUN                | JSON-Liste von STUN/TURN-Servern für WebRTC       |
| `SKIP_COOLDOWN_MS` | `600000` (10 Min.)         | Wie lange man jemanden nach „weiter“ nicht wieder trifft |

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
public/
  index.html        Start, Suche, Anruf, Overlays
  css/style.css
  js/app.js         Ablauf der App
  js/rtc.js         WebRTC-Verbindung
  js/media.js       Mikrofon, Kamera, Demo-Modus
  js/visualizer.js  Stimm-Visualisierung
  js/swipe.js       Swipe-Geste
  js/games.js       Spiele-Oberfläche
test/               Tests für Matching und Spiele (node:test)
```

**Wie „erst Stimme, dann Kamera“ technisch funktioniert:** Beim Verbindungsaufbau
wird neben Audio schon ein leerer Video-Kanal ausgehandelt – aber ohne Kamera.
Die Kamera wird erst nach dem Match per `replaceTrack()` eingesetzt. Vorher wird
also nie ein Bild gesendet, und die Kamera-Lampe bleibt aus. Das Match selbst
entscheidet der Server: nur wenn beide geliked haben, bekommen beide das Signal.

## Ideen für danach

- Konten und gespeicherte Matches, damit man sich wiederfinden kann
- Moderation: Meldungen speichern und auswerten, Sperren
- Weitere Spiele (z. B. Zeichnen & Raten, Wahrheit oder Pflicht light)
- Filter nach Alter und Entfernung
