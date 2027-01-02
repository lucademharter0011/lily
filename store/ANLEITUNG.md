# lily in den Play Store bringen

Diese Schritte kannst nur du machen, weil sie an deinem Namen, deinem Ausweis und deinem
Geld hängen. Alles andere liegt fertig in diesem Ordner.

| Datei | Wofür |
| --- | --- |
| `lily.aab` | die App zum Hochladen |
| `TEXTE.md` und `bilder/` | Name, Beschreibung, Symbol, Screenshots |
| `video-mikrofon-dienst.mp4` | Video, das Google zum Mikrofon-Dienst sehen will |
| `lily-store-test.apk` | dieselbe App zum direkten Ausprobieren auf dem Handy |

Menüs in der Play Console heißen manchmal etwas anders. Die Suche oben hilft dann.

## 0. Zuerst: Schlüssel sichern

Der Ordner `lily-schluessel` in deinem Windows-Benutzerordner enthält deinen Signaturschlüssel samt Passwort.
Kopiere ihn auf einen USB-Stick und gib ihn niemandem. Ohne ihn kannst du lily nicht
aktualisieren, bis Google dir einen neuen freischaltet.

## 1. Server vorbereiten

1. Der neue Stand muss auf `main` und bei Render online sein (**Manual Deploy → Deploy latest commit**).
2. Bei Render unter **Environment** eintragen:

   | Name | Inhalt |
   | --- | --- |
   | `OPERATOR_NAME` | dein voller Name oder deine Firma |
   | `OPERATOR_ADDRESS` | deine Anschrift, Zeilen mit `\|` trennen: `Weg 1\|12345 Ort` |
   | `CONTACT_EMAIL` | E-Mail-Adresse für lily, am besten eine eigene |
   | `ADMIN_PASSWORD` | ein langes Passwort (mindestens 12 Zeichen) für die Meldungen |

   **Achtung:** Name, Anschrift und E-Mail stehen danach öffentlich im Impressum.
3. Bezahlten Plan wählen, eine Festplatte (**Disk**) mit dem Pfad `/data` anlegen und
   `DATA_DIR` mit dem Wert `/data` eintragen. Erst dann schläft der Server nicht mehr ein,
   und Meldungen, Sperren und wartende Nachrichten überleben einen Neustart.
4. Prüfen, dass überall deine Angaben stehen:
   <https://lily-dating.onrender.com/impressum>, `/datenschutz`, `/regeln`, `/kinderschutz`

Meldungen liest und bearbeitest du unter <https://lily-dating.onrender.com/moderation>.
Der Benutzername ist egal, das Passwort ist `ADMIN_PASSWORD`. Schau dort regelmäßig hinein,
Google verlangt, dass jemand Meldungen bearbeitet.

## 2. Entwicklerkonto anlegen

1. <https://play.google.com/console> öffnen und registrieren. Einmalig 25 Dollar.
2. Kontotyp: **Privat** geht. Google prüft deinen Ausweis und dein Android-Handy. Das kann
   einige Tage dauern.

## 3. App anlegen und hochladen

1. **App erstellen**: Name `lily – Dating per Stimme`, Sprache Deutsch, App, kostenlos.
2. **Testen und veröffentlichen → Geschlossener Test → Neuen Release erstellen**.
3. „Play App-Signatur“ annehmen und `lily.aab` hochladen.

4. **Wichtig, sonst geht die Anmeldung nicht:** Google signiert die App neu. Öffne in der Play
   Console die Seite „App-Signatur“ und kopiere vom **App-Signaturschlüssel** SHA-1 und SHA-256.
   Beide in Firebase eintragen: Projekteinstellungen → Allgemein → „lily Android“ →
   „Fingerabdruck hinzufügen“.

Wer die alte Testversion auf dem Handy hat, muss sie vorher deinstallieren.

## 4. Fragen beantworten (App-Inhalte)

| Frage | Antwort |
| --- | --- |
| Datenschutzerklärung | `https://lily-dating.onrender.com/datenschutz` |
| Werbung | Nein |
| Anmeldedaten (früher „App-Zugriff“) | Ja, zugangsbeschränkt, dann den englischen Text unten einfügen |
| Zielgruppe | nur **18 und älter**, dazu den Zugriff für Minderjährige sperren |
| Kategorie | **Dating** |
| Kinderschutz-Standards | `https://lily-dating.onrender.com/kinderschutz`, Kontakt: dein Name und deine E-Mail |
| Altersfreigabe | Kommunikation/Soziales. „Sozial“, Dating: Ja, genauer Standort: Nein (nur grobe Entfernung), Käufe: Nein, Blockieren und Melden: Ja, Chatmoderation: Nein |
| Werbe-ID | Nein |
| Behörden-, Finanz-, Gesundheits-App | Nein |

**Anmeldedaten (für die Prüfer bei Google):**

```
No Google account and no SMS code is needed for the review.
1. Open lily, accept the terms and tap "Sign in".
2. Tap "App reviewer login" below the sign-in buttons and enter the username and password given here.
3. Fill in the profile: first name, an age of 18 or more, choose "Non-binary" and "Everyone", type "Wien" into the location field and pick it from the list.
lily connects two people who are online at the same time, so a call needs a second person:
open https://lily-dating.onrender.com in a desktop browser and sign in there the same way with the second account (reviewer2).
Press the search button on both devices and allow the microphone. Both are connected within seconds.
Swipe right on both sides to turn on the cameras. The flag icon opens "report" and "block".
Both logins are reusable, work in every country and do not expire.
```

Die Benutzernamen sind `reviewer1` und `reviewer2`. Die Passwörter denkst du dir aus, trägst sie
bei Render als `REVIEW_PASSWORD_1` und `REVIEW_PASSWORD_2` ein (mindestens 12 Zeichen) und dieselben
in der Play Console unter „Anmeldedaten“. Sie gehören nicht ins öffentliche Repo.

**Vordergrunddienst „Mikrofon“:** Anwendungsfall „Audiozugriff im Hintergrund“. Lade
`video-mikrofon-dienst.mp4` bei YouTube als **nicht gelistet** hoch und trage den Link ein.

```
lily is a voice call app. When the user starts a call and then switches to another app, the foreground service keeps the microphone and the call running and shows the notification "Gespräch läuft". It starts only after the user joins a call and stops when the call ends. Without it, the other person would suddenly hear nothing and the call would drop.
```

## 5. Datensicherheit

- Erhebt die App Daten? **Ja.** Verschlüsselt übertragen? **Ja.** Kann man die Löschung
  verlangen? **Ja**, Link: `https://lily-dating.onrender.com/datenschutz#loeschen`
- Weitergabe an Dritte? **Nein.** (Google prüft die Anmeldung als Dienstleister.) Konto in der App? **Ja**,
  mit Google (oder Apple oder E-Mail, sobald eingerichtet) und Telefonnummer. Löschen: in der App unter Profil → „Meine Daten löschen“, Link wie oben

| Datentyp | Nur kurz verarbeitet? | Nötig? | Zweck |
| --- | --- | --- | --- |
| Name | Nein (steht in Meldungen) | Ja | App-Funktion, Sicherheit |
| Ungefährer Standort (Karte, Suche oder GPS, gerundet) | Ja | Ja | App-Funktion |
| Sexuelle Orientierung | Ja | Ja | App-Funktion |
| Andere personenbezogene Daten (Alter, Geschlecht) | Nein (Alter steht in Meldungen) | Ja | App-Funktion, Sicherheit |
| Sprachaufnahmen (Prompts, Sprachnachrichten) | Nein (bis zur Zustellung gespeichert) | Nein | App-Funktion |
| Fotos (eigene Sticker) | Nein (bis zur Zustellung gespeichert) | Nein | App-Funktion |
| Telefonnummer (Anmeldung per SMS oder im Chat geschickt) | Nein | Ja | App-Funktion, Kontoverwaltung, Betrugsprävention |
| E-Mail-Adresse, Name, Nutzer-ID (Anmeldung mit Google, Apple oder E-Mail) | Nein (nur ein Prüfwert der ID bleibt) | Ja | Kontoverwaltung |
| Andere In-App-Nachrichten (Chat) | Nein (bis zur Zustellung gespeichert) | Nein | App-Funktion |
| Andere von Nutzern erstellte Inhalte (Profiltexte, Meldungen) | Nein | Nein | App-Funktion, Sicherheit |
| Geräte- oder andere IDs | Nein | Ja | Betrugsprävention, Sicherheit |

Stimme und Bild im Gespräch gehen verschlüsselt von Gerät zu Gerät. Google verlangt dafür keine Angabe.

## 6. Zwölf Leute, vierzehn Tage

Neue private Konten müssen erst testen: **mindestens 12 Personen, 14 Tage am Stück**.

1. Beim geschlossenen Test eine Liste mit ihren Google-Mailadressen anlegen.
2. Den Test zur Prüfung schicken. Nach der Freigabe bekommst du einen Link für die zwölf.
3. Alle müssen den Test annehmen, lily installieren und auch wirklich benutzen.
4. Nach 14 Tagen auf dem Dashboard **Produktionszugriff beantragen** und danach den Release
   für alle veröffentlichen.

## Vorher noch klären

- Lass Datenschutz, Regeln und Impressum von jemandem prüfen, der sich mit Recht auskennt.
  Die Texte passen zu dem, was lily tut, ersetzen aber keine Rechtsberatung.
- Prüfe, ob der Name „lily“ für eine Dating-App frei ist (Markensuche: <https://www.tmdn.org/tmview/>).
- Die App-Kennung `de.lily.app` lässt sich nach dem ersten Hochladen nie mehr ändern.

## Neue Version hochladen

1. In `android/app/build.gradle` `versionCode` um eins erhöhen.
2. `npm run android:store` ausführen.
3. `store/lily.aab` in der Play Console als neuen Release hochladen.
