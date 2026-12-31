import type { Call } from '../api/client.ts';

const WORKER = '/push-sw.js';
export const canPush = (): boolean => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const current = async (): Promise<PushSubscription | null> => (await (await navigator.serviceWorker.getRegistration(WORKER))?.pushManager.getSubscription()) ?? null;
export const pushOn = async (): Promise<boolean> => canPush() && Notification.permission === 'granted' && !!(await current().catch(() => null));

/** Liga o aviso neste aparelho. Falso: o navegador não permitiu. */
export async function enablePush(call: Call, locale: string): Promise<boolean> {
  if ((await Notification.requestPermission().catch(() => 'denied')) !== 'granted') return false;
  const { publicKey } = await call('getPush', {});
  await navigator.serviceWorker.register(`${WORKER}?lang=${locale}`);
  const push = (await navigator.serviceWorker.ready).pushManager;
  const key = Uint8Array.from(atob(publicKey.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
  const made = await push.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await call('putPush', { body: { endpoint: made.endpoint, origin: location.origin, on: true } });
  return true;
}

export async function disablePush(call: Call): Promise<void> {
  const made = await current();
  if (!made) return;
  await call('putPush', { body: { endpoint: made.endpoint, origin: location.origin, on: false } });
  await made.unsubscribe();
}

/** Ao sair da conta: o aparelho deixa de receber, e o servidor esquece no próximo envio. */
export const dropPush = (): void => { if (canPush()) void current().then((s) => s?.unsubscribe()).catch(() => {}); };
