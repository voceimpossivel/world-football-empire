import { useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { useQuery } from '../app/data.ts';
import { ATTRIBUTES, type Attribute } from '../app/game.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Timeline } from '../ui/timeline.tsx';
import { ClubName, Position, Shirt } from '../ui/club.tsx';
import { Bar, Loaded, PageTitle, Panel, Select, TableWrap } from '../ui/kit.tsx';
import { PlayerPhoto } from '../ui/photo.tsx';
import { ProposeFor } from './transfers.tsx';

type History = NonNullable<Routes['getPlayer']['response']['attributeHistory']>;
function Evolution({ history, today, position }: { history: History; today: string; position: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const [attribute, pick] = useState<Attribute>(position === 'GK' ? 'goalkeeping' : 'passing');
  const old = [...history].reverse(), points = old.map((h) => ({ day: h.effectiveOn, value: h[attribute] })).filter((p, i, all) => i === 0 || p.value !== all[i - 1]!.value);
  return (
    <Panel title={t('player.evolution')}>
      <Select label={t('player.attribute')} value={attribute} options={ATTRIBUTES.map((a) => [a, t(`attribute.${a}`)] as const)} onChange={pick} />
      <Timeline key={attribute} label={t(`attribute.${attribute}`)} points={points} until={today} text={(p) => String(p.value)} tick={i18n.compact} least={20} />
      <details><summary>{t('player.evolutionTable')}</summary><TableWrap><table>
        <thead><tr><th scope="col">{t('fixtures.day')}</th><th scope="col" className="num">{t(`attribute.${attribute}`)}</th></tr></thead>
        <tbody>{[...points].reverse().map((p) => <tr key={p.day}><th scope="row">{i18n.day(p.day)}</th><td className="num">{p.value}</td></tr>)}</tbody>
      </table></TableWrap></details>
    </Panel>
  );
}

export function PlayerPage({ playerId }: { playerId: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const query = useQuery('getPlayer', { params: { playerId } }, WORLD_REFRESH);
  return (
    <Loaded query={query}>{(p) => {
      const now = p.attributeHistory?.[0], first = p.attributeHistory?.at(-1);
      const grew = now && first && now !== first ? first : null;
      const facts: [string, string][] = [
        [t('player.age'), t('player.ageValue', { age: p.age, day: i18n.day(p.birthDate) })], [t('player.country'), p.country.name], [t('player.foot'), t(`foot.${p.preferredFoot}`)], [t('player.height'), t('player.cm', { n: p.heightCm })],
        [t('player.secondary'), p.secondaryPositions.map((x) => i18n.code('position', x)).join(', ') || t('app.none')], [t('player.season', { year: p.season.year }), t('player.seasonValue', { matches: p.season.matches, minutes: p.season.minutes })],
      ];
      return (
        <>
          <PageTitle club={p.club ?? { name: '' }} art={<Shirt club={p.club ?? { name: '' }} keeper={p.position === 'GK'} />} sub={<p className="lede who"><Position code={p.position} full />{p.club && <Link to={href.club(p.club.id)}><ClubName club={p.club} /></Link>}{p.team && <span>{i18n.code('category', p.team.category)}</span>}{p.retired && <span>{t('player.retired')}</span>}</p>}>{p.name}</PageTitle>
          {p.club && <ProposeFor target={{ id: p.id, name: p.name, club: p.club.name }} universeId={p.universeId} clubId={p.club.id} />}
          <div className="dash"><div className="stack">
          <Panel title={t('player.facts')}><PlayerPhoto name={p.name} birthDate={p.birthDate} /><dl className="facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></Panel>
          {grew && <Evolution history={p.attributeHistory!} today={p.currentDay} position={p.position} />}
          {p.injuries && (
            <Panel title={t('injury.title')}>{!p.injuries.length ? <p className="hint">{t('injury.never')}</p> : (
              <TableWrap><table>
                <thead><tr><th scope="col">{t('fixtures.day')}</th><th scope="col">{t('injury.injury')}</th><th scope="col">{t('injury.severity')}</th><th scope="col">{t('injury.origin')}</th><th scope="col">{t('injury.back')}</th></tr></thead>
                <tbody>{p.injuries.map((x, i) => <tr key={i}><th scope="row">{i18n.day(x.injuredOn)}</th><td>{i18n.code('injury.type', x.type)}{x.recurrence && <span className="hint"> ({t('injury.recurrence')})</span>}</td><td>{i18n.code('injury.severity', x.severity)}</td><td>{x.matchId ? <Link to={href.match(x.matchId)}>{i18n.code('injury.origin', x.origin)}</Link> : i18n.code('injury.origin', x.origin)}</td><td>{x.returnedOn ? i18n.day(x.returnedOn) : t('injury.expected', { from: i18n.day(x.expectedFrom), to: i18n.day(x.expectedTo) })}</td></tr>)}</tbody>
              </table></TableWrap>
            )}</Panel>
          )}
          {p.potentialEstimates.length > 0 && (
            <Panel title={t('player.potential')}>
              <p className="hint">{t('player.potentialHint')}</p>
              <TableWrap><table>
                <thead><tr><th scope="col">{t('player.estimatedOn')}</th><th scope="col">{t('player.range')}</th><th scope="col" className="num">{t('player.confidence')}</th></tr></thead>
                <tbody>{p.potentialEstimates.map((e) => <tr key={`${e.clubId}-${e.estimatedOn}`}><th scope="row">{i18n.day(e.estimatedOn)}</th><td className="with-bar"><span className="num">{t('player.between', { low: e.low, high: e.high })}</span><Bar value={e.high} low={e.low} /></td><td className="num">{i18n.percent(e.confidence)}</td></tr>)}</tbody>
              </table></TableWrap>
            </Panel>
          )}
          </div>
          <Panel title={t('player.attributes')} aside={now && <p className="hint">{t('player.measured', { day: i18n.day(now.effectiveOn) })}</p>}>
            {!now ? <p>{t(p.attributeHistory ? 'player.noAttributes' : 'player.hiddenAttributes')}</p> : (
              <TableWrap><table>
                <thead><tr><th scope="col">{t('player.attribute')}</th><th scope="col">{t('player.now')}</th>{grew && <th scope="col" className="num">{t('player.since', { day: i18n.day(grew.effectiveOn) })}</th>}</tr></thead>
                <tbody>{ATTRIBUTES.map((a) => <tr key={a}><th scope="row">{t(`attribute.${a}`)}</th><td className="with-bar"><span className="num">{now[a]}</span><Bar value={now[a]} /></td>{grew && <td className="num">{i18n.signed(now[a] - grew[a])}</td>}</tr>)}</tbody>
              </table></TableWrap>
            )}
          </Panel>
          </div>
        </>
      );
    }}</Loaded>
  );
}
