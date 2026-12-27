// Baut die Android-App und trägt dabei die Adresse des lily-Servers ein, damit
// sie auf dem Handy niemand abtippen muss.
//
//   node scripts/android.mjs sync|run|open|apk
//
// Adresse: LILY_SERVER, falls gesetzt (z. B. https://lily.example.de), sonst die
// Adresse dieses PCs im WLAN mit Port 3000.

import { spawnSync } from 'node:child_process';
import { createSocket } from 'node:dgram';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const android = path.join(root, 'android');
const windows = process.platform === 'win32';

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

async function serverAddress() {
  const wanted = (process.env.LILY_SERVER || '').trim();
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

async function sync() {
  const address = await serverAddress();
  cap('sync', 'android');
  fs.writeFileSync(
    path.join(android, 'app/src/main/assets/public/app-config.js'),
    `window.LILY_SERVER = ${JSON.stringify(address)};\n`,
  );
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
    // .bat-Dateien startet Node unter Windows nur über die Shell
    if (windows) run('.\\gradlew.bat assembleDebug', [], { cwd: android, shell: true });
    else run('./gradlew', ['assembleDebug'], { cwd: android });
    console.log(`\nFertig: ${path.join(android, 'app/build/outputs/apk/debug/app-debug.apk')}`);
  },
};

const task = tasks[process.argv[2]];
if (!task) {
  console.error('Aufruf: node scripts/android.mjs sync|run|open|apk');
  process.exit(1);
}
await task();
