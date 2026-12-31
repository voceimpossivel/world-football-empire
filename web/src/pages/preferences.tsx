import { useEffect, useRef, useState } from 'react';
import { useAction } from '../app/data.ts';
import { useUi } from '../app/context.tsx';
import { useMe } from '../app/me.tsx';
import { CRESTS } from '../app/identity.ts';
import { SCALES } from '../app/prefs.ts';
import { canPush, disablePush, enablePush, pushOn } from '../app/push.ts';
import { LOCALES, localeCodes, type Locale } from '../i18n/index.ts';
import { Check, Failure, PageTitle, Panel, Select } from '../ui/kit.tsx';

export function PreferencesPage() {
  const { i18n: { t, locale }, setLocale, prefs, setPrefs } = useUi();
  const { reload } = useMe();
  const { error, run } = useAction();
  // Uma troca durante o envio da anterior vai logo depois dela: vale a última escolha.
  const wanted = useRef(locale), sending = useRef(false);
  const change = async (l: Locale) => {
    wanted.current = l;
    setLocale(l);
    if (sending.current) return;
    sending.current = true;
    for (let saved = locale; saved !== wanted.current;) {
      const next = wanted.current;
      if (await run((call) => call('updateMe', { body: { locale: next } }))) saved = next;
      else { wanted.current = saved; setLocale(saved); }
    }
    sending.current = false;
    void reload();
  };
  const [refused, refuse] = useState(false);
  // O navegador só pergunta depois de um gesto da pessoa, e a resposta vale para o site inteiro.
  const notify = async (on: boolean) => {
    const ok = on && 'Notification' in window && (await Notification.requestPermission().catch(() => 'denied')) === 'granted';
    refuse(on && !ok);
    setPrefs({ notify: ok });
  };
  // O aviso fora do jogo é deste aparelho: quem diz se está ligado é o próprio navegador.
  const [away, setAway] = useState(false), [awayProblem, setAwayProblem] = useState<'refused' | 'failed'>(), push = useAction();
  useEffect(() => { void pushOn().then(setAway); }, []);
  const notifyAway = (on: boolean) => void push.run(async (call) => {
    if (!on) { await disablePush(call); setAway(false); return; }
    const result = await enablePush(call, locale);
    setAwayProblem(result === 'on' ? undefined : result); setAway(result === 'on');
  });
  return (
    <>
      <PageTitle>{t('prefs.title')}</PageTitle>
      <Panel title={t('prefs.language')}>
        <Failure error={error} />
        <Select label={t('prefs.language')} hideLabel hint={t('prefs.languageHint')} value={locale} options={localeCodes.map((l) => [l, LOCALES[l].name])} onChange={(l) => void change(l)} />
      </Panel>
      <Panel title={t('prefs.display')} aside={<p className="hint">{t('prefs.displayHint')}</p>}>
        <div className="stack">
          <Select label={t('prefs.theme')} value={prefs.theme} options={[['system', t('prefs.theme.system')], ['light', t('prefs.theme.light')], ['dark', t('prefs.theme.dark')]]} onChange={(theme) => setPrefs({ theme })} />
          <Select label={t('prefs.scale')} value={String(prefs.scale)} options={SCALES.map((s) => [String(s), `${s}%`])} onChange={(s) => setPrefs({ scale: Number(s) })} />
          <Check label={t('prefs.contrast')} hint={t('prefs.contrastHint')} checked={prefs.contrast} onChange={(contrast) => setPrefs({ contrast })} />
          <Check label={t('prefs.motion')} checked={prefs.motion} onChange={(motion) => setPrefs({ motion })} />
          <Check label={t('prefs.pitch')} hint={t('prefs.pitchHint')} checked={prefs.pitch} onChange={(pitch) => setPrefs({ pitch })} />
          <Check label={t('prefs.keys')} hint={t('prefs.keysHint')} checked={prefs.keys} onChange={(keys) => setPrefs({ keys })} />
        </div>
      </Panel>
      <Panel title={t('prefs.notices')} aside={<p className="hint">{t('prefs.displayHint')}</p>}>
        <Check label={t('prefs.notify')} hint={t('prefs.notifyHint')} checked={prefs.notify} onChange={(on) => void notify(on)} />
        {canPush() && <Check label={t('prefs.away')} hint={t('prefs.awayHint')} checked={away} onChange={notifyAway} />}
        <Failure error={push.error} />
        <div role="status">{(refused || awayProblem === 'refused') && <p>{t('prefs.notifyRefused')}</p>}{awayProblem === 'failed' && <p>{t('prefs.awayFailed')}</p>}</div>
      </Panel>
      <Panel title={t('prefs.crests')}>
        <p>{t('prefs.crestsNotice')}</p>
        <ul>{CRESTS.map((c) => <li key={c.club}><a href={c.source} target="_blank" rel="noreferrer">{c.club}</a></li>)}</ul>
      </Panel>
    </>
  );
}
