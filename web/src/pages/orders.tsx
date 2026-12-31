import { useEffect, useRef, useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { ApiError } from '../api/client.ts';
import { onPitch, type Live } from '../app/broadcast.ts';
import { useSession, useUi } from '../app/context.tsx';
import type { Beats } from '../app/live.ts';
import { useAction } from '../app/data.ts';
import { Button, Failure, Panel, Range, Select } from '../ui/kit.tsx';

type Match = Routes['getMatch']['response'];
type Side = 'home' | 'away';
type Body = Routes['submitCommand']['body'];
type Order = Body extends infer B ? B extends Body ? Omit<B, 'clientKey' | 'side'> : never : never;

const FORMATIONS = ['4-4-2', '4-3-3', '3-5-2'] as const;
type Tactics = NonNullable<NonNullable<Live['orders']>[Side]>;
const TACTICS = ['formation', 'line', 'width', 'intensity'] as const;
const LEVELS = ['line', 'width', 'intensity'] as const;
/** Abaixo dos 30 s em que o servidor passa o time para a inteligência artificial. */
const SIGN_OF_LIFE = 10_000;

/** Enquanto a tela está aberta, avisa o servidor que há alguém no comando. */
function useAttendance(matchId: string, side: Side, beats: Beats): void {
  const { call } = useSession();
  useEffect(() => {
    // Uma falha aqui não precisa de aviso próprio: a transmissão mostra a queda, e quem comanda cada lado.
    let last = 0;
    const sign = () => {
      if (Date.now() - last < SIGN_OF_LIFE) return;
      last = Date.now();
      void call('attendMatch', { params: { matchId }, body: { side } }).catch(() => {});
    };
    sign();
    // Com a aba escondida o navegador atrasa os relógios, mas não a transmissão: cada mensagem dela também marca o tempo.
    beats.add(sign);
    const timer = setInterval(sign, 1000);
    return () => { beats.delete(sign); clearInterval(timer); };
  }, [call, matchId, side, beats]);
}

/** Ordens durante o jogo. O servidor grava antes de aplicar; o efeito aparece nos lances. */
export function Orders({ match, side, live, beats }: { match: Match; side: Side; live: Live; beats: Beats }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  useAttendance(match.id, side, beats);
  const { busy, error, run } = useAction();
  // O controle segue a ordem em vigor até a pessoa mexer nele; volta a seguir quando o motor cumpre o que ela pediu.
  const now = live.orders?.[side] ?? null;
  const [draft, setDraft] = useState<Partial<Tactics>>({});
  useEffect(() => { if (now) setDraft((d) => (TACTICS.some((k) => d[k] === now[k]) ? Object.fromEntries(TACTICS.flatMap((k) => (d[k] === undefined || d[k] === now[k] ? [] : [[k, d[k]]]))) : d)); }, [now]);
  const tactics: Tactics = { formation: '4-4-2', line: 50, width: 50, intensity: 50, ...now, ...draft };
  const inForce = (k: keyof Tactics) => (now ? t('orders.inForce', { value: now[k] }) : '');
  const [swap, setSwap] = useState({ out: '', in: '' });
  // Sem resposta, a mesma ordem vai com a mesma chave, e o servidor não a repete.
  const pending = useRef<{ order: string; clientKey: string } | null>(null);
  const send = async (order: Order): Promise<boolean> => {
    const text = JSON.stringify(order);
    if (pending.current?.order !== text) pending.current = { order: text, clientKey: crypto.randomUUID() };
    const { clientKey } = pending.current;
    const ok = await run(async (call) => {
      try { await call('submitCommand', { params: { matchId: match.id }, body: { ...order, clientKey, side } as Body }); }
      catch (e) { if (!(e instanceof ApiError && (e.code === 'offline' || e.code === 'match_server_unavailable' || e.code === 'rate_limited'))) pending.current = null; throw e; }
    });
    if (ok) { pending.current = null; say(t('orders.received')); }
    return ok;
  };
  const { playing, waiting } = onPitch(live.events, side, match[side].lineup.map((p) => p.rosterIndex));
  const names = (list: readonly number[]) => [['', t('orders.choose')] as const, ...list.map((n) => [String(n), match[side].lineup.find((p) => p.rosterIndex === n)!.name] as const)];
  const out = playing.includes(Number(swap.out)) ? swap.out : '', into = waiting.includes(Number(swap.in)) ? swap.in : '';
  // Indisponível sem `disabled`, para o foco do teclado não se perder quando a ordem é enviada.
  const off = busy || live.phase !== 'live';
  return (
    <Panel title={t('orders.title', { club: match[side].name })}>
      <p className="hint">{t('orders.hint')}</p>
      <div className="orders">
        <form onSubmit={(e) => { e.preventDefault(); void send({ type: 'set_formation', formation: tactics.formation }); }}>
          <Select label={t('lineup.formation')} {...(now && { hint: inForce('formation') })} value={tactics.formation} options={FORMATIONS.map((f) => [f, f] as const)} onChange={(formation) => setDraft({ ...draft, formation })} />
          <Button type="submit" busy={off}>{t('orders.formation')}</Button>
        </form>
        {LEVELS.map((k) => (
          <form key={k} onSubmit={(e) => { e.preventDefault(); void send({ type: `set_${k}`, value: tactics[k] }); }}>
            <Range label={t(`orders.${k}`)} hint={[t(`lineup.${k}Hint`), inForce(k)].filter(Boolean).join(' ')} value={tactics[k]} onChange={(v) => setDraft({ ...draft, [k]: v })} />
            <Button type="submit" busy={off}>{t(`orders.set.${k}`)}</Button>
          </form>
        ))}
        <form className="swap" onSubmit={(e) => { e.preventDefault(); void send({ type: 'substitute', outIndex: Number(out), inIndex: Number(into) }).then((ok) => { if (ok) setSwap({ out: '', in: '' }); }); }}>
          <Select label={t('orders.out')} value={out} options={names(playing)} onChange={(v) => setSwap({ out: v, in: into })} />
          <Select label={t('orders.in')} hint={t('orders.swapHint')} value={into} options={names(waiting)} onChange={(v) => setSwap({ out, in: v })} />
          <Button type="submit" busy={off || !out || !into}>{t('orders.swap')}</Button>
        </form>
      </div>
      <Failure error={error} />
    </Panel>
  );
}
