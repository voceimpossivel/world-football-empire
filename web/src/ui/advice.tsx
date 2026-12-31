import { useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { useUi } from '../app/context.tsx';
import { levelOf } from '../app/academy.ts';
import { ATTRIBUTES, alsoPlays, place, type Draft, type SquadPlayer } from '../app/game.ts';
import { Button, Panel, Select } from './kit.tsx';
import './advice.css';

type Offer = Routes['getSuggestedLineup']['response'];
interface Swap { at: number; slot: string; out: SquadPlayer | undefined; into: SquadPlayer }
/** O que mais pesa em cada posição vai no alto da comparação; o resto segue na ordem de sempre. */
const FIRST: Record<string, readonly (typeof ATTRIBUTES)[number][]> = {
  GK: ['goalkeeping', 'positioning', 'composure', 'passing'], CB: ['tackling', 'positioning', 'strength', 'pace'], RB: ['pace', 'stamina', 'tackling', 'passing'], LB: ['pace', 'stamina', 'tackling', 'passing'],
  RW: ['pace', 'dribbling', 'acceleration', 'finishing'], LW: ['pace', 'dribbling', 'acceleration', 'finishing'], ST: ['finishing', 'composure', 'positioning', 'pace'],
};
const MIDFIELD = ['passing', 'stamina', 'positioning', 'dribbling'] as const;
export const ordered = (position: string) => { const top = FIRST[position] ?? MIDFIELD; return [...top, ...ATTRIBUTES.filter((a) => !top.includes(a))]; };
const round = (p: SquadPlayer) => Math.round(levelOf(p) ?? 0);

/** O que muda entre o time na tela e o da comissão, cada troca com o motivo, e o melhor de cada posição. */
export function Advice({ offer, draft, slots, squad, away, disabled, onChange }: { offer: Offer | undefined; draft: Draft; slots: readonly string[]; squad: readonly SquadPlayer[]; away: ReadonlySet<string>; disabled: boolean; onChange: (d: Draft) => void }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const find = (id: string | null | undefined) => squad.find((p) => p.id === id);
  const wanted = new Set(offer?.starters.map((s) => s.playerId) ?? []), fielded = new Set(draft.starters);
  const out = draft.starters.map((id, at) => ({ id, at })).filter((x) => x.id === null || !wanted.has(x.id));
  const into = (offer?.starters ?? []).filter((s) => !fielded.has(s.playerId));
  // Primeiro quem entra na posição de quem sai; o que sobrar vai na ordem das vagas.
  const swaps: Swap[] = [];
  for (const s of into) {
    const player = find(s.playerId);
    if (!player || !out.length) continue;
    const at = Math.max(0, out.findIndex((x) => slots[x.at] === s.position || slots[x.at] === player.position));
    const [gone] = out.splice(at, 1);
    swaps.push({ at: gone!.at, slot: slots[gone!.at]!, out: find(gone!.id), into: player });
  }
  const why = ({ out: a, into: b }: Swap): string => {
    if (!a) return t('advice.why.empty');
    const reasons = [
      a.injury && t('advice.why.injured'),
      away.has(a.id) && t('advice.why.away'),
      levelOf(a) !== null && round(b) > round(a) && t('advice.why.level', { n: round(b) - round(a) }),
      a.condition !== null && b.condition !== null && b.condition - a.condition >= .05 && t('advice.why.fresher', { a: i18n.percent(b.condition), b: i18n.percent(a.condition) }),
      a.condition !== null && b.condition !== null && a.condition - b.condition >= .05 && t('advice.why.tired', { a: i18n.percent(b.condition), b: i18n.percent(a.condition) }),
    ].filter(Boolean);
    return reasons.length ? reasons.join(' · ') : t('advice.why.fit');
  };
  const [pair, setPair] = useState<[string, string] | null>(null);
  const left = find(pair?.[0] ?? swaps[0]?.out?.id ?? draft.starters[0]), right = find(pair?.[1] ?? swaps[0]?.into.id ?? draft.bench[0]);
  const options = squad.map((p) => [p.id, `${p.name} (${i18n.code('position.short', p.position)})`] as const);
  const keepers = left?.position === 'GK' || right?.position === 'GK';
  const rows: [string, (p: SquadPlayer) => number | null, (n: number) => string][] = [
    ...(squad.some((p) => p.attributes) ? [[t('advice.level'), levelOf, (n: number) => String(Math.round(n))] as [string, (p: SquadPlayer) => number | null, (n: number) => string]] : []),
    [t('advice.condition'), (p) => p.condition, i18n.percent],
    ...(ordered(left?.position ?? '').filter((a) => keepers || a !== 'goalkeeping').map((a) => [t(`attribute.${a}`), (p: SquadPlayer) => p.attributes?.[a] ?? null, (n: number) => String(Math.round(n))] as [string, (p: SquadPlayer) => number | null, (n: number) => string])),
  ];
  return (
    <div id="advice"><Panel title={t('advice.title')}>
      {!offer ? null : swaps.length === 0 ? <p>{t('advice.none')}</p> : <ul className="swaps">{swaps.map((s) => (
        <li key={s.at}>
          <p><strong>{i18n.code('position.short', s.slot)}</strong> {s.out ? t('advice.swap', { out: `${s.out.name} (${round(s.out)})`, into: `${s.into.name} (${round(s.into)})` }) : t('advice.put', { into: `${s.into.name} (${round(s.into)})` })}</p>
          <p className="hint">{why(s)}</p>
          <div className="actions">
            <Button disabled={disabled} onClick={() => onChange(place(draft, 'starters', s.at, s.into.id))}>{t('advice.do')}</Button>
            {s.out && <Button onClick={() => setPair([s.out!.id, s.into.id])}>{t('advice.compare')}</Button>}
          </div>
        </li>
      ))}</ul>}
      <details open={pair !== null || undefined}>
        <summary>{t('advice.two')}</summary>
        <div className="pick-two">
          <Select label={t('advice.first')} value={left?.id ?? ''} options={options} onChange={(id) => setPair([id, right?.id ?? id])} />
          <Select label={t('advice.second')} value={right?.id ?? ''} options={options} onChange={(id) => setPair([left?.id ?? id, id])} />
        </div>
        {left && right && <dl className="face-off">
          <div className="face-names"><dt><span className="sr">{t('player.attribute')}</span></dt><dd>{left.name}</dd><dd>{right.name}</dd></div>
          {rows.map(([label, value, show]) => { const a = value(left), b = value(right), x = a === null ? '–' : show(a), y = b === null ? '–' : show(b); return (
            <div key={label}><dt>{label}</dt><dd data-best={(x !== y && a !== null && b !== null && a > b) || undefined}>{x}</dd><dd data-best={(x !== y && a !== null && b !== null && b > a) || undefined}>{y}</dd></div>
          ); })}
        </dl>}
      </details>
      <details>
        <summary>{t('advice.best')}</summary>
        <dl className="bests">{[...new Set(slots)].map((slot) => (
          <div key={slot}><dt>{i18n.code('position', slot)}</dt><dd>{squad.filter((p) => !p.injury && !away.has(p.id) && (p.position === slot || alsoPlays(p, slot))).sort((a, b) => round(b) - round(a)).slice(0, 3).map((p) => (
            <span key={p.id} data-in={fielded.has(p.id) || undefined}>{p.name} <strong>{round(p)}</strong>{p.position !== slot && ` · ${t('advice.natural', { position: i18n.code('position.short', p.position) })}`}{fielded.has(p.id) && ` · ${t('advice.in')}`}</span>
          ))}</dd></div>
        ))}</dl>
      </details>
    </Panel></div>
  );
}
