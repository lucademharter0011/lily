// Brücke zur Android-App (Capacitor). Im Browser ist hier alles einfach „aus“.

export const isNativeApp = Boolean(
  window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform(),
);

const plugins = {};

// Anruf-Dienst: hält das Gespräch am Leben, wenn die App im Hintergrund ist,
// und zeigt dabei die Benachrichtigung „Gespräch läuft“.
export const callService = {
  start(text) { callServiceDo('start', text); },
  update(text) { callServiceDo('update', text); },
  stop() { callServiceDo('stop'); },
};

function callServiceDo(method, text) {
  const plugin = nativePlugin('CallService');
  if (!plugin) return;
  plugin[method]({ text }).catch(() => { /* ältere App ohne Dienst */ });
}

// Bluetooth-Headset: einmal um Erlaubnis fragen, bevor das Mikrofon aufgeht.
export async function prepareAudioRoute() {
  const plugin = nativePlugin('AudioRoute');
  if (plugin) await plugin.prepare().catch(() => { /* ältere App */ });
}

// Android-Einstellungen von lily, falls eine Erlaubnis dauerhaft abgelehnt ist.
export function openAppSettings() {
  const plugin = nativePlugin('AppSettings');
  if (plugin) plugin.open().catch(() => { /* ältere App */ });
}

// Gibt ein natives Plugin zurück (z. B. 'App', 'LocalNetwork') – im Browser null.
export function nativePlugin(name) {
  if (!isNativeApp) return null;
  if (!(name in plugins)) {
    const cap = window.Capacitor;
    plugins[name] = cap.registerPlugin ? cap.registerPlugin(name) : (cap.Plugins && cap.Plugins[name]) || null;
  }
  return plugins[name];
}
