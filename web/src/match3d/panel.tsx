/** Porta de entrada da partida em 3D. O desenho em si, que é pesado, só é baixado quando alguém vai assistir. */
import { lazy, Suspense, useEffect, useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import type { Live } from '../app/broadcast.ts';
import { useUi } from '../app/context.tsx';
import { Button, Notice, Panel } from '../ui/kit.tsx';
import { useQuery } from '../app/data.ts';
import type { LiveFeed } from './feed.ts';
import { early } from './files.ts';
import './match3d.css';

type Match = Routes['getMatch']['response'];
function Broken() {
  const { i18n: { t } } = useUi();
  return <Notice kind="error"><p>{t('pitch.failed')}</p></Notice>;
}
// Sem rede ou com a página mais velha que o servidor, falta só o campo: o resto da tela continua.
// O código vem antes dos arquivos: dividindo a rede com eles, o quadro do campo demorava o dobro para aparecer.
const view = () => { const code = import('./view.tsx'); void code.then(early, () => {}); return code; };
const LiveView = lazy(() => view().then((m) => ({ default: m.LiveView })).catch(() => ({ default: Broken })));
const ReplayView = lazy(() => view().then((m) => ({ default: m.ReplayView })).catch(() => ({ default: Broken })));
function Loading() {
  const { i18n: { t } } = useUi();
  return <p className="loading" role="status">{t('pitch.loading')}</p>;
}
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** `pace`: a pessoa pode apressar a partida (mundo solo). */
export function LivePitch({ match, live, feed, pace, drawn }: { match: Match; live: Live; feed: LiveFeed; pace: boolean; drawn?: () => void }) {
  const { i18n: { t }, prefs, setPrefs } = useUi();
  // Quem pediu menos movimento liga o campo a cada partida, se quiser.
  const [asked, ask] = useState(false);
  const on = prefs.pitch && (asked || !(prefs.motion || still()));
  // Com o campo desligado não há o que carregar: avisa na hora, para o apito não esperar o teto.
  useEffect(() => { if (!on) drawn?.(); }, [on]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Panel title={t('pitch.title')} aside={on && <Button kind="quiet" onClick={() => { ask(false); setPrefs({ pitch: false }); }}>{t('pitch.hide')}</Button>}>
      {on ? <Suspense fallback={<Loading />}><LiveView match={match} live={live} feed={feed} pace={pace} {...(drawn ? { drawn } : {})} /></Suspense>
        : <div className="pitch3d-off"><p>{t('pitch.offLive')}</p><Button kind="primary" onClick={() => { ask(true); setPrefs({ pitch: true }); }}>{t('pitch.show')}</Button></div>}
    </Panel>
  );
}

/** A gravação é pedida ao mesmo tempo que o código do campo. */
function Asked({ match }: { match: Match }) {
  const query = useQuery('getReplay', { params: { matchId: match.id } });
  return <Suspense fallback={<Loading />}><ReplayView match={match} query={query} /></Suspense>;
}
/** Só a pedido: refazer uma partida ocupa o servidor, que tem poucas vagas para isso. */
export function ReplayPitch({ match }: { match: Match }) {
  const { i18n: { t } } = useUi();
  const [on, set] = useState(false);
  return (
    <Panel title={t('pitch.title')} aside={on && <Button kind="quiet" onClick={() => set(false)}>{t('pitch.hide')}</Button>}>
      {on ? <Asked match={match} />
        : <div className="pitch3d-off"><p>{t('pitch.offReplay')}</p><Button kind="primary" onClick={() => set(true)}>{t('pitch.watch')}</Button></div>}
    </Panel>
  );
}
