import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { refreshAll, useAction, useQuery } from '../app/data.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { levelOf } from '../app/academy.ts';
import { alsoPlays, type SquadPlayer } from '../app/game.ts';
import { href } from '../app/paths.ts';
import { Button, Failure, Panel } from './kit.tsx';
import './advice.css';

type Saved = Routes['getLineup']['response'];
const level = (p: SquadPlayer) => levelOf(p) ?? 0;
/** Sem ninguém da posição, vale quem joga perto dela antes de quem joga do outro lado do campo. */
const near = (position: string): readonly string[] => (['RB', 'CB', 'LB'].includes(position) ? ['RB', 'CB', 'LB'] : ['RW', 'LW', 'ST', 'CM']);

/** Titular da escalação salva que não pode jogar, com o melhor disponível da posição e a troca de todos num toque. */
export function Unfit({ saved, squad, onDone }: { saved: Saved; squad: readonly SquadPlayer[]; onDone: () => Promise<unknown> }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const { busy, error, run } = useAction();
  if (!saved.canEdit || !saved.version) return null;
  // Quem já está entre os onze, ou tem problema no banco, não serve de substituto.
  const taken = new Set([...saved.starters.map((s) => s.playerId), ...saved.bench.filter((s) => s.problem).map((s) => s.playerId)]);
  const swaps = saved.starters.flatMap((s, at) => {
    if (!s.problem) return [];
    const free = squad.filter((p) => !p.injury && !taken.has(p.id) && (p.position === 'GK') === (s.position === 'GK'));
    const best = [(p: SquadPlayer) => p.position === s.position, (p: SquadPlayer) => alsoPlays(p, s.position), (p: SquadPlayer) => near(s.position).includes(p.position), () => true]
      .map((fits) => free.filter(fits).sort((a, b) => level(b) - level(a))[0]).find(Boolean);
    if (best) taken.add(best.id);
    return [{ at, out: s, into: best }];
  });
  if (!swaps.length) return null;
  const ready = swaps.every((s) => s.into);
  const swap = async () => {
    const starters = saved.starters.map((s, at) => swaps.find((x) => x.at === at)?.into?.id ?? s.playerId);
    const bench = saved.bench.filter((s) => !s.problem && !starters.includes(s.playerId)).map((s) => s.playerId);
    const ok = await run(async (call) => { try { await call('putLineup', { params: { teamId: saved.teamId }, body: { version: saved.version, starters, bench, orders: saved.orders } }); } finally { await onDone(); refreshAll(); } });
    if (ok) say(t('unfit.done'));
  };
  return (
    <Panel title={t('unfit.title', { n: swaps.length })}>
      <ul className="swaps">{swaps.map((s) => (
        <li key={s.at}>
          <p><strong>{i18n.code('position.short', s.out.position)}</strong> <Link to={href.player(s.out.playerId)}>{s.out.name}</Link>: {i18n.code('lineup.problem', s.out.problem!).toLocaleLowerCase()}</p>
          <p className="hint">{s.into ? t('unfit.into', { name: s.into.name, position: i18n.code('position.short', s.into.position), n: Math.round(level(s.into)) }) : t('unfit.nobody')}</p>
        </li>
      ))}</ul>
      <Failure error={error} />
      {ready && <div className="actions"><Button kind="primary" busy={busy} onClick={() => void swap()}>{t('unfit.swap', { n: swaps.length })}</Button></div>}
    </Panel>
  );
}

/** A mesma troca no Início, que não tem a escalação carregada. */
export function UnfitHome({ teamId }: { teamId: string }) {
  const lineup = useQuery('getLineup', { params: { teamId } }, WORLD_REFRESH), squad = useQuery('getSquad', { params: { teamId } }, WORLD_REFRESH);
  return lineup.data && squad.data ? <Unfit saved={lineup.data} squad={squad.data.players} onDone={lineup.reload} /> : null;
}
