import { Link, useUi } from '../app/context.tsx';
import { useQuery } from '../app/data.ts';
import { ATTRIBUTES } from '../app/game.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Bar, Loaded, PageTitle, Panel } from '../ui/kit.tsx';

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
          <PageTitle sub={<p className="lede">{i18n.code('position', p.position)}{p.club && <>, <Link to={href.club(p.club.id)}>{p.club.name}</Link></>}{p.team && ` (${i18n.code('category', p.team.category)})`}{p.retired && `, ${t('player.retired')}`}</p>}>{p.name}</PageTitle>
          <Panel title={t('player.facts')}><dl className="facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></Panel>
          <Panel title={t('player.attributes')} aside={now && <p className="hint">{t('player.measured', { day: i18n.day(now.effectiveOn) })}</p>}>
            {!now ? <p>{t(p.attributeHistory ? 'player.noAttributes' : 'player.hiddenAttributes')}</p> : (
              <div className="table-wrap"><table>
                <thead><tr><th scope="col">{t('player.attribute')}</th><th scope="col">{t('player.now')}</th>{grew && <th scope="col" className="num">{t('player.since', { day: i18n.day(grew.effectiveOn) })}</th>}</tr></thead>
                <tbody>{ATTRIBUTES.map((a) => <tr key={a}><th scope="row">{t(`attribute.${a}`)}</th><td className="with-bar"><span className="num">{now[a]}</span><Bar value={now[a]} /></td>{grew && <td className="num">{i18n.signed(now[a] - grew[a])}</td>}</tr>)}</tbody>
              </table></div>
            )}
          </Panel>
          {p.potentialEstimates.length > 0 && (
            <Panel title={t('player.potential')}>
              <p className="hint">{t('player.potentialHint')}</p>
              <div className="table-wrap"><table>
                <thead><tr><th scope="col">{t('player.estimatedOn')}</th><th scope="col">{t('player.range')}</th><th scope="col" className="num">{t('player.confidence')}</th></tr></thead>
                <tbody>{p.potentialEstimates.map((e) => <tr key={`${e.clubId}-${e.estimatedOn}`}><th scope="row">{i18n.day(e.estimatedOn)}</th><td className="with-bar"><span className="num">{t('player.between', { low: e.low, high: e.high })}</span><Bar value={e.high} low={e.low} /></td><td className="num">{i18n.percent(e.confidence)}</td></tr>)}</tbody>
              </table></div>
            </Panel>
          )}
        </>
      );
    }}</Loaded>
  );
}
