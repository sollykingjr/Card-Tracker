// ── notifications.js — turn the app's own notifications on or off (Settings) ───
let notifyKey = null;

const notifySupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const notifyPost = (path, body) => fetch(`${WORKER}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })
  .then(r => { if (!r.ok) throw new Error('request failed'); return r.json(); });

if (notifySupported()) navigator.serviceWorker.register('sw.js').catch(e => console.error('service worker:', e.message));

async function notifySubscription() {
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}

async function notifyRender(message) {
  const status = document.getElementById('settings-notify-status');
  const toggle = document.getElementById('settings-notify-btn');
  const test = document.getElementById('settings-notify-test');
  if (!status) return;
  if (!notifySupported()) {
    status.textContent = 'On iPhone, open Card Tracker from its Home Screen icon to turn these on.';
    toggle.style.display = test.style.display = 'none';
    return;
  }
  let sub = null;
  try {
    sub = await notifySubscription();
    // Fetched ahead of the tap: iPhone only asks permission right after a tap
    if (!notifyKey) notifyKey = (await (await fetch(`${WORKER}/push-key`)).json()).key;
    // Keeps the server's list right if it ever lost this device
    if (sub && Notification.permission === 'granted') await notifyPost('/push-subscribe', sub.toJSON());
  } catch (e) { console.error('notifications:', e.message); }
  const on = !!sub && Notification.permission === 'granted';
  status.textContent = message || (on ? 'On for this device.'
    : Notification.permission === 'denied' ? 'Blocked. Allow Card Tracker in iPhone Settings → Notifications.'
    : 'Off for this device.');
  toggle.textContent = on ? 'Turn off notifications' : 'Turn on notifications';
  toggle.dataset.on = on ? '1' : '';
  test.style.display = on ? 'block' : 'none';
}

async function notifyToggle() {
  const btn = document.getElementById('settings-notify-btn');
  btn.disabled = true;
  let message = '';
  try {
    if (btn.dataset.on) {
      const sub = await notifySubscription();
      if (sub) { await notifyPost('/push-unsubscribe', sub.toJSON()); await sub.unsubscribe(); }
    } else if (notifyKey && await Notification.requestPermission() === 'granted') {
      const reg = await navigator.serviceWorker.ready;
      const raw = atob(notifyKey.replace(/-/g, '+').replace(/_/g, '/'));
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(raw, c => c.charCodeAt(0)) });
      await notifyPost('/push-subscribe', sub.toJSON());
    }
  } catch (e) {
    console.error('notifications:', e.message);
    message = 'That didn’t work. Try again.';
  }
  btn.disabled = false;
  notifyRender(message);
}

async function notifyTest() {
  let message = 'Test sent.';
  try {
    const res = await notifyPost('/push-test');
    if (!res.sent) message = 'The test didn’t send. Turn notifications off and on again.';
  } catch (e) { message = 'The test didn’t send. Try again.'; }
  notifyRender(message);
}
