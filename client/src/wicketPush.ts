import { api, post } from './api';
export const supported = () =>
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
async function registration() {
  if (!supported())
    throw Error(
      'Use a supported browser. On iPhone, install to Home Screen and open the app there.',
    );
  const reg = await navigator.serviceWorker.getRegistration('/');
  if (!reg?.active) throw Error('The app is still installing. Reload and try again.');
  return reg;
}
export async function alertStatus() {
  if (!supported() || Notification.permission !== 'granted') return 0;
  const reg = await registration();
  const sub = await reg.pushManager.getSubscription();
  if (!sub) return 0;
  return (await post<{ expires: number }>('/api/push/status', sub)).expires;
}
export async function togglePush(enabled: boolean) {
  if (!supported())
    throw Error('On iPhone, open the installed Home Screen app. Otherwise use a Web Push browser.');
  if (!enabled && (await Notification.requestPermission()) !== 'granted')
    throw Error('Allow notifications in site settings to enable wicket alerts.');
  const reg = await registration();
  let sub = await reg.pushManager.getSubscription();
  if (enabled) {
    if (sub) {
      try {
        await post('/api/push/unsubscribe', sub);
      } catch {
        if (!(await sub.unsubscribe())) throw Error('Could not turn off alerts. Please retry.');
        return 0;
      }
      await sub.unsubscribe().catch(() => false);
    }
    return 0;
  }
  const { publicKey } = await api<{ publicKey: string }>('/api/push/key');
  const bytes = Uint8Array.from(atob(publicKey.replace(/-/g, '+').replace(/_/g, '/')), (c) =>
    c.charCodeAt(0),
  );
  const existing = sub?.options.applicationServerKey;
  if (sub && existing && !bytes.every((b, i) => b === new Uint8Array(existing)[i])) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
  return (await post<{ expires: number }>('/api/push/subscribe', sub)).expires;
}
