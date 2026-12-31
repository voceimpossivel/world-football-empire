import { useState } from 'react';
import type { Call } from '../api/client.ts';
import { validHandle } from '../pages/account.tsx';
import { Field } from '../ui/kit.tsx';
import { useUi } from './context.tsx';
import { useMe } from './me.tsx';

/** A conta nasce com um apelido técnico ("treinador-3f9a…"), que não é nome de ninguém. */
export const autoHandle = (h: string): boolean => /^treinador-[0-9a-f]{10}$/i.test(h);

/** O nome a mostrar de outra pessoa: o apelido automático nunca aparece na tela. */
export function useShownName(): (handle: string) => string {
  const { i18n: { t } } = useUi();
  return (handle) => (autoHandle(handle) ? t('person.unnamed') : handle);
}

/** Quem ainda tem o apelido automático escolhe um antes de aparecer para os amigos. `required`: sem nome válido não segue. */
export function useNickname({ required = true }: { required?: boolean } = {}) {
  const { i18n: { t } } = useUi();
  const { profile, reload } = useMe();
  const [handle, setHandle] = useState('');
  const needed = autoHandle(profile.handle), typed = handle.trim();
  return {
    ready: !needed || validHandle(typed) || (!required && typed === ''),
    field: needed ? <Field label={t('worlds.yourName')} hint={t('worlds.yourNameHint')} value={handle} maxLength={24} autoComplete="off" onChange={(e) => setHandle(e.target.value)} /> : null,
    save: async (call: Call): Promise<void> => { if (needed && typed !== '') { await call('updateMe', { body: { handle: typed } }); await reload(); } },
  };
}
