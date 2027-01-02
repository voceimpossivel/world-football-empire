import { useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { known, overall } from '../app/academy.ts';
import { Link, useUi } from '../app/context.tsx';
import { useQuery } from '../app/data.ts';
import { ATTRIBUTES, type Attribute } from '../app/game.ts';
import { WORLD_REFRESH, useMe } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Timeline } from '../ui/timeline.tsx';
import { Stand } from '../ui/athlete.tsx';
import { ClubName, Position } from '../ui/club.tsx';
import { Bar, Loaded, PageTitle, Panel, Select, TableWrap } from '../ui/kit.tsx';
import { Development } from './development.tsx';
import { Numbers, RealCareer } from './career.tsx';
import { Manage, Quick } from './manage.tsx';
import { OwnLoan } from './loans.tsx';
import { CompareWith } from '../ui/compare.tsx';
import { PlayerPhoto } from '../ui/photo.tsx';
import { Stats } from './stats.tsx';
import { ProposeFor } from './transfers.tsx';
import { StakesFor } from './stakes.tsx';
import { Scout } from '../ui/scout.tsx';

type History = NonNullable<Routes['getPlayer']['response']['attributeHistory']>;
function Evolution({ history, today, position }: { history: History; today: string; position: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const [attribute, pick] = useState<Attribute>(position === 'GK' ? 'goalkeeping' : 'passing');
  const old = [...history].reverse(), points = old.map((h) => ({ day: h.effectiveOn, value: h[attribute] })).filter((p, i, all) => i === 0 || p.value !== all[i - 1]!.value);
  return (
    <Panel title={t('player.evolution')}>
      <Select label={t('player.attribute')} value={attribute} options={ATTRIBUTES.map((a) => [a, t(`attribute.${a}`)] as const)} onChange={pick} />
      <Timeline key={attribute} label={t(`attribute.${attribute}`)} points={points} until={today} text={(p) => String(p.value)} least={20} />
      <details><summary>{t('player.evolutionTable')}</summary><TableWrap><table>
        <thead><tr><th scope="col">{t('fixtures.day')}</th><th scope="col" className="num">{t(`attribute.${attribute}`)}</th></tr></thead>
        <tbody>{[...points].reverse().map((p) => <tr key={p.day}><th scope="row">{i18n.day(p.day)}</th><td className="num">{p.value}</td></tr>)}</tbody>
      </table></TableWrap></details>
    </Panel>
  );
}

const RINGS = [25, 50, 75, 100], CENTRE = 170, REACH = 118;
/** Goleiro só entra na teia de goleiro: nos outros, o eixo quase zerado deformaria o desenho. */
function Web({ values, keeper }: { values: Record<Attribute, number>; keeper: boolean }) {
  const { i18n: { t } } = useUi();
  const axes = ATTRIBUTES.filter((a) => keeper || a !== 'goalkeeping');
  const at = (i: number, r: number): [number, number] => { const a = (i / axes.length) * 2 * Math.PI - Math.PI / 2; return [CENTRE + Math.cos(a) * r, CENTRE + Math.sin(a) * r]; };
  const path = (r: (i: number) => number) => axes.map((_, i) => at(i, r(i)).map((n) => n.toFixed(1)).join(' ')).join(' ');
  return (
    <svg className="web" viewBox="0 0 340 340" aria-hidden="true">
      {[...RINGS].reverse().map((v) => <polygon key={v} className="ring" points={path(() => (v / 100) * REACH)} />)}
      <polygon className="shape" points={path((i) => (values[axes[i]!] / 100) * REACH)} />
      {axes.map((a, i) => { const [x, y] = at(i, (values[a] / 100) * REACH), [lx, ly] = at(i, REACH + 26); return <g key={a}><circle className="dot" cx={x} cy={y} r="3.5" /><text x={lx} y={ly - 2} textAnchor="middle">{t(`attribute.short.${a}`)}</text><text className="value" x={lx} y={ly + 13} textAnchor="middle">{values[a]}</text></g>; })}
    </svg>
  );
}

type Player = Routes['getPlayer']['response'];
/** Emprestado pelo meu clube, mostra o empréstimo; de outro clube, a proposta. */
function Deal({ p, club, reload }: { p: Player; club: NonNullable<Player['club']>; reload: () => Promise<void> }) {
  const mine = useMe().clubs.find((c) => c.universeId === p.universeId && c.permissions.includes('contracts.view'));
  const propose = <ProposeFor target={{ id: p.id, name: p.name, club: club.name }} universeId={p.universeId} clubId={club.id} />;
  return <>{mine ? <OwnLoan clubId={mine.id} playerId={p.id} onChange={reload}>{propose}</OwnLoan> : propose}<StakesFor universeId={p.universeId} playerId={p.id} name={p.name} onDone={() => void reload()} /></>;
}

export function PlayerPage({ playerId }: { playerId: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const query = useQuery('getPlayer', { params: { playerId } }, WORLD_REFRESH);
  return (
    <Loaded query={query}>{(p) => {
      const now = p.attributeHistory?.[0], first = p.attributeHistory?.at(-1);
      const grew = now && first && now !== first ? first : null;
      const guess = (field: (typeof p.estimated)[number], value: string): string => (p.estimated.includes(field) ? t('player.estimatedValue', { value }) : value);
      const facts: [string, string][] = [
        // Data sorteada não aparece: dia e mês não são da pessoa.
        [t('player.age'), p.estimated.includes('birth') ? guess('birth', t('player.ageOnly', { age: p.age })) : t('player.ageValue', { age: p.age, day: i18n.day(p.birthDate) })], [t('player.country'), p.country.name], [t('player.foot'), guess('foot', t(`foot.${p.preferredFoot}`))], [t('player.height'), guess('height', t('player.cm', { n: p.heightCm }))],
        ...(p.estimated.includes('position') ? [[t('player.positionGuess'), t('player.positionGuessValue', { position: i18n.code('position', p.position) })] as [string, string]] : []),
        // Sem fonte, a segunda posição sorteada (ou a falta dela) não diz nada sobre a pessoa: não aparece.
        ...(p.estimated.includes('secondary') ? [] : [[t('player.secondary'), p.secondaryPositions.map((x) => i18n.code('position', x)).join(', ') || t('player.onlyThis')] as [string, string]]),
      ];
      // Os três maiores atributos medidos, só para quem pode vê-los.
      const best = now && ATTRIBUTES.filter((a) => a !== 'goalkeeping' || p.position === 'GK').sort((a, b) => now[b] - now[a]).slice(0, 3);
      return (
        <>
          <PageTitle club={p.club ?? { name: '' }} art={<Stand id={p.id} name={p.name} club={p.club ?? { name: '' }} keeper={p.position === 'GK'} heightCm={p.heightCm} />} sub={<><p className="lede who">{now && <span className="overall">{t('development.level')} <strong>{Math.round(overall(now, p.position === 'GK'))}</strong></span>}<Position code={p.position} full />{p.estimated.includes('position') && <span>{t('player.estimatedTag')}</span>}{p.club && <Link to={href.club(p.club.id)}><ClubName club={p.club} /></Link>}{p.team && <span>{i18n.code('category', p.team.category)}</span>}{p.retired && <span>{t('player.retired')}</span>}</p>
            <Quick p={p} />
            <dl className="facts bio">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
            {best && now && <dl className="best" aria-label={t('player.best')}>{best.map((a) => <div key={a}><dt>{t(`attribute.${a}`)}</dt><dd>{now[a]}</dd></div>)}</dl>}</>}>{p.name}</PageTitle>
          {p.club && <Deal p={p} club={p.club} reload={query.reload} />}
          {p.watch && <Scout playerId={p.id} name={p.name} universeId={p.universeId} keeper={p.position === 'GK'} watch={p.watch} reload={query.reload} />}
          {!p.retired && <div className="actions"><CompareWith playerId={p.id} name={p.name} universeId={p.universeId} /></div>}
          {p.pass && !p.retired && <Panel title={t('pass.title')}>
            <ul className="formation">
              <li><p><Link to={href.club(p.pass.clubId)}>{p.pass.name}</Link> <strong className="num">{t('pass.share', { pct: p.pass.pct })}</strong></p></li>
              {p.pass.others.map((o, i) => <li key={`${o.clubId}-${i}`}><p><Link to={href.club(o.clubId)}>{o.name}</Link> <strong className="num">{o.profitOverCents === null ? t('pass.share', { pct: o.pct }) : t('pass.profit', { pct: o.pct, over: i18n.money(o.profitOverCents) })}</strong></p></li>)}
            </ul>
            <p className="hint">{t('pass.hint')}</p>
          </Panel>}
          <Manage p={p} reload={query.reload} />
          <Development p={p} />
          <Stats playerId={p.id} keeper={p.position === 'GK'} />
          {p.formation.length > 0 && <Panel title={t('formation.title')}>
            <p className="hint">{t('formation.hint')}</p>
            <ul className="formation">{p.formation.map((f) => (
              <li key={`${f.clubId}${f.fromAge}`}>
                <p><Link to={href.club(f.clubId)}>{f.name}</Link>, {f.fromAge === f.toAge ? t('formation.age', { a: f.fromAge }) : t('formation.ages', { a: f.fromAge, b: f.toAge })}</p>
                <p><strong className="num">{f.current ? t('formation.current') : [!!f.homePct && t('formation.home', { pct: i18n.number(f.homePct) }), t('formation.abroad', { pct: i18n.number(f.abroadPct) })].filter(Boolean).join(' · ')}</strong></p>
                <small className="hint">{t(f.fromSource ? 'formation.source' : 'formation.world')}</small>
              </li>
            ))}</ul>
          </Panel>}
          {p.career ? <RealCareer career={p.career} clubId={p.club?.id} keeper={p.position === 'GK'} estimate={p.careerEstimate} />
            : p.realPlayer && <Panel title={t('career.title')}><Numbers career={null} clubId={p.club?.id} keeper={p.position === 'GK'} estimate={p.careerEstimate} /></Panel>}
          <div className="dash"><div className="stack">
          <PlayerPhoto name={p.name} birthDate={p.birthDate} />
          {grew && <Evolution history={p.attributeHistory!} today={p.currentDay} position={p.position} />}
          {p.injuries && (
            <Panel title={t('injury.title')}>{!p.injuries.length ? <p className="hint">{t('injury.never')}</p> : (
              <TableWrap><table className="stacked" role="table">
                <thead role="rowgroup"><tr role="row"><th scope="col">{t('fixtures.day')}</th><th scope="col">{t('injury.injury')}</th><th scope="col">{t('injury.severity')}</th><th scope="col">{t('injury.origin')}</th><th scope="col">{t('injury.back')}</th></tr></thead>
                <tbody role="rowgroup">{p.injuries.map((x, i) => <tr key={i} role="row"><th scope="row" role="rowheader">{i18n.day(x.injuredOn)}</th><td role="cell" data-label={t('injury.injury')}>{i18n.code('injury.type', x.type)}{x.recurrence && <span className="hint"> ({t('injury.recurrence')})</span>}</td><td role="cell" data-label={t('injury.severity')}>{i18n.code('injury.severity', x.severity)}</td><td role="cell" data-label={t('injury.origin')}>{x.matchId ? <Link to={href.match(x.matchId)}>{i18n.code('injury.origin', x.origin)}</Link> : i18n.code('injury.origin', x.origin)}</td><td role="cell" data-label={t('injury.back')}>{x.returnedOn ? i18n.day(x.returnedOn) : t(x.expectedTo < p.currentDay ? 'injury.expectedLate' : 'injury.expected', { from: i18n.day(x.expectedFrom), to: i18n.day(x.expectedTo) })}</td></tr>)}</tbody>
              </table></TableWrap>
            )}</Panel>
          )}
          {p.potentialEstimates.length > 0 && (
            <Panel title={t('player.potential')}>
              <p className="hint">{t('player.potentialHint')}</p>
              <TableWrap><table className="potential">
                <thead><tr><th scope="col">{t('player.estimatedOn')}</th><th scope="col">{t('player.range')}</th><th scope="col" className="num">{t('player.confidence')}</th></tr></thead>
                <tbody>{p.potentialEstimates.map((e) => <tr key={`${e.clubId}-${e.estimatedOn}`}><th scope="row">{i18n.day(e.estimatedOn)}</th><td className="with-bar"><span className="num">{t('player.between', { low: e.low, high: e.high })}</span><Bar value={e.high} low={e.low} /></td><td className="num">{t(`known.short.${known(e.confidence)}`)}</td></tr>)}</tbody>
              </table></TableWrap>
            </Panel>
          )}
          </div>
          <Panel title={t('player.attributes')} aside={now && <p className="hint">{t('player.measured', { day: i18n.day(now.effectiveOn) })}</p>}>
            {now && <Web values={now} keeper={p.position === 'GK'} />}
            {!now ? <p>{t(p.attributeHistory ? 'player.noAttributes' : 'player.hiddenAttributes')}</p> : (
              <details><summary>{t('player.attributesTable')}</summary><TableWrap><table>
                <thead><tr><th scope="col">{t('player.attribute')}</th><th scope="col">{t('player.now')}</th>{grew && <th scope="col" className="num">{t('player.since', { day: i18n.day(grew.effectiveOn) })}</th>}</tr></thead>
                <tbody>{ATTRIBUTES.map((a) => <tr key={a}><th scope="row">{t(`attribute.${a}`)}</th><td className="with-bar"><span className="num">{now[a]}</span><Bar value={now[a]} /></td>{grew && <td className="num">{i18n.signed(now[a] - grew[a])}</td>}</tr>)}</tbody>
              </table></TableWrap></details>
            )}
          </Panel>
          </div>
        </>
      );
    }}</Loaded>
  );
}
