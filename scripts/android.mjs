// Baut die Android-App und trägt dabei die Adresse des lily-Servers ein, damit
// sie auf dem Handy niemand abtippen muss.
//
//   node scripts/android.mjs sync|run|open|apk     zum Testen
//   node scripts/android.mjs store                 signiert für den Play Store
//
// Adresse: LILY_SERVER, falls gesetzt (z. B. https://lily.example.de), sonst die
// Adresse dieses PCs im WLAN mit Port 3000. Für den Play Store: der Server im Internet.

import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createSocket } from 'node:dgram';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const android = path.join(root, 'android');
const windows = process.platform === 'win32';
const STORE_SERVER = 'https://lily-dating.onrender.com';
// Bewusst außerhalb des Projekts: Das Repo ist öffentlich, der Schlüssel darf nie hinein.
const keyFolder = process.env.LILY_KEYS || path.join(os.homedir(), 'lily-schluessel');

function run(command, args, options = {}) {
  const { status, error } = spawnSync(command, args, { cwd: root, stdio: 'inherit', ...options });
  if (error) console.error(error.message);
  if (status !== 0) process.exit(status || 1);
}

const cap = (...args) => run(process.execPath, [path.join(root, 'node_modules/@capacitor/cli/bin/capacitor'), ...args]);

// Über welche eigene Adresse ginge es ins Netz? Es wird dabei nichts gesendet.
function ownAddress() {
  return new Promise((resolve) => {
    const socket = createSocket('udp4');
    const done = (address) => {
      socket.close();
      resolve(address);
    };
    socket.once('error', () => done(null));
    socket.connect(53, '1.1.1.1', () => done(socket.address().address));
  });
}

async function serverAddress(fallback) {
  const wanted = (process.env.LILY_SERVER || fallback).trim();
  if (!wanted) {
    const own = await ownAddress();
    return own ? `http://${own}:3000` : 'http://10.0.2.2:3000'; // ohne Netz: nur Emulator
  }
  const url = URL.canParse(wanted) ? new URL(wanted) : null;
  if (!url || !/^https?:$/.test(url.protocol)) {
    console.error(`LILY_SERVER ist keine gültige Adresse: ${wanted} (Beispiel: https://lily.example.de)`);
    process.exit(1);
  }
  return url.origin;
}

// .bat-Dateien startet Node unter Windows nur über die Shell
function gradle(tasks, env = {}) {
  const options = { cwd: android, env: { ...process.env, ...env } };
  if (windows) run(`.\\gradlew.bat ${tasks.join(' ')}`, [], { ...options, shell: true });
  else run('./gradlew', tasks, options);
}

// Legt beim ersten Mal den Schlüssel an, mit dem Google deine Updates erkennt.
function signingFile() {
  const file = path.join(keyFolder, 'signatur.properties');
  if (fs.existsSync(file)) return file;
  const store = path.join(keyFolder, 'lily-upload.jks');
  if (fs.existsSync(store)) {
    console.error(`Der Schlüssel ${store} ist da, aber ${file} mit dem Passwort fehlt. Bitte aus der Sicherung zurückholen.`);
    process.exit(1);
  }
  fs.mkdirSync(keyFolder, { recursive: true });
  const password = randomBytes(24).toString('base64url');
  const keytool = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', 'keytool') : 'keytool';
  // Das Passwort geht über die Umgebung, damit es in keiner Prozessliste steht.
  run(keytool, [
    '-genkeypair', '-keystore', store, '-alias', 'upload', '-keyalg', 'RSA', '-keysize', '4096',
    '-validity', '10950', '-dname', 'CN=lily', '-storepass:env', 'LILY_KEY_PASSWORD', '-keypass:env', 'LILY_KEY_PASSWORD',
  ], { env: { ...process.env, LILY_KEY_PASSWORD: password } });
  fs.writeFileSync(file, `storeFile=${store.replaceAll('\\', '/')}\nkeyAlias=upload\npassword=${password}\n`, { mode: 0o600 });
  console.log(`\nNeuer Signaturschlüssel in ${keyFolder}. Diesen Ordner sichern und niemandem geben!\n`);
  return file;
}

async function sync({ store = false } = {}) {
  const address = await serverAddress(store ? STORE_SERVER : '');
  if (store && !address.startsWith('https://')) {
    console.error(`Für den Play Store muss der Server über https erreichbar sein, nicht über ${address}`);
    process.exit(1);
  }
  cap('sync', 'android');
  fs.writeFileSync(
    path.join(android, 'app/src/main/assets/public/app-config.js'),
    `window.LILY_SERVER = ${JSON.stringify(address)};\nwindow.LILY_STORE = ${store};\n`,
  );
  if (store) {
    // Zum Testen darf die App auch Server ohne https im WLAN erreichen, im Store nicht.
    const file = path.join(android, 'app/src/main/assets/capacitor.config.json');
    const config = JSON.parse(fs.readFileSync(file, 'utf8'));
    Object.assign(config.server, { androidScheme: 'https', cleartext: false });
    fs.writeFileSync(file, JSON.stringify(config, null, 2));
  }
  console.log(`\nServer-Adresse in der App: ${address}\n`);
}

const tasks = {
  sync,
  async run() {
    await sync();
    cap('run', 'android', '--no-sync');
  },
  async open() {
    await sync();
    cap('open', 'android');
  },
  async apk() {
    await sync();
    gradle(['assembleDebug']);
    console.log(`\nFertig: ${path.join(android, 'app/build/outputs/apk/debug/app-debug.apk')}`);
  },
  // .aab für den Play Store und dieselbe App als .apk zum Ausprobieren
  async store() {
    await sync({ store: true });
    gradle(['bundleRelease', 'assembleRelease'], { LILY_SIGNING: signingFile() });
    const out = path.join(root, 'store');
    fs.mkdirSync(out, { recursive: true });
    const outputs = path.join(android, 'app/build/outputs');
    fs.copyFileSync(path.join(outputs, 'bundle/release/app-release.aab'), path.join(out, 'lily.aab'));
    fs.copyFileSync(path.join(outputs, 'apk/release/app-release.apk'), path.join(out, 'lily-store-test.apk'));
    console.log(`\nFertig: ${path.join(out, 'lily.aab')}`);
  },
};

const task = tasks[process.argv[2]];
if (!task) {
  console.error('Aufruf: node scripts/android.mjs sync|run|open|apk|store');
  process.exit(1);
}
await task();
