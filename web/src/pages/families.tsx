import { useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { useAction, useQuery } from '../app/data.ts';
import { WORLD_REFRESH, type MyClub } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Position } from '../ui/club.tsx';
import { Button, Check, Confirm, Empty, Loaded, Notice, Panel } from '../ui/kit.tsx';
import '../ui/academy.css';

type Family = Routes['getFamilyTargets']['response'];
type Item = Family['packages'][number]['item'];
type Boy = Family['targets'][number]['player'];
/** Um garoto a quem se pode propor: de fora há indenização, o da casa só o pacote. */
interface Who { player: Boy; years: number; compensation: string; home: boolean }
const SHOWN = 6;

function Cash({ clubId, total }: { clubId: string; total: bigint }) {
  const { i18n } = useUi();
  const cash = useQuery('getClubFinance', { params: { clubId }, query: { limit: '1' } }, WORLD_REFRESH).data?.accounts.find((a) => a.code === 'cash')?.balanceCents;
  return cash === undefined ? null : <p className="hint">{i18n.t(BigInt(cash) < total ? 'family.short' : 'family.cash', { cash: i18n.money(cash) })}</p>;
}

/** O custo inteiro aparece antes de propor: indenização mais o pacote de cada ano até os 18. */
function Offer({ clubId, who, data, mine, reload, onClose }: { clubId: string; who: Who; data: Family; mine: MyClub | undefined; reload: () => Promise<unknown>; onClose: () => void }) {
  const { i18n, say } = useUi(), { t } = i18n, { run, busy, error } = useAction();
  const [items, setItems] = useState<Item[]>([]);
  const year = data.packages.filter((p) => items.includes(p.item)).reduce((n, p) => n + BigInt(p.yearCostCents), 0n);
  const total = BigInt(who.compensation) + BigInt(who.years) * year;
  const sees = mine?.permissions.includes('finance.view') ?? false;
  const send = async () => {
    if (await run(async (call) => {
      try {
        const r = await call('offerFamily', { params: { clubId, playerId: who.player.id }, body: { items, costCents: String(total) } });
        say(t(`family.result.${r.outcome}`, { player: who.player.name, day: i18n.day(r.decideOn), why: r.reason ? t(`family.reason.${r.reason}`) : '' }));
      } finally { await reload(); }
    })) onClose();
  };
  return (
    <Confirm title={t(who.home ? 'family.keepTitle' : 'family.offerTitle', { player: who.player.name })} action={t('family.send', { total: i18n.price(String(total)) })} off={!items.length} busy={busy} error={error} onConfirm={() => void send()} onClose={onClose}>
      <p className="hint">{t('family.pick')}</p>
      {data.packages.map((p) => <Check key={p.item} label={t(`family.item.${p.item}`)} hint={t('family.perYear', { value: i18n.money(p.yearCostCents) })} checked={items.includes(p.item)} onChange={(on) => setItems(on ? [...items, p.item] : items.filter((x) => x !== p.item))} />)}
      <dl className="family-bill">
        {!who.home && <><dt>{t('family.compensation')}</dt><dd>{i18n.money(who.compensation)}</dd></>}
        <dt>{t('family.support', { n: who.years })}</dt><dd>{i18n.money(String(BigInt(who.years) * year))}</dd>
        <dt className="family-total">{t('family.total')}</dt><dd className="family-total">{i18n.money(String(total))}</dd>
      </dl>
      {sees && <Cash clubId={clubId} total={total} />}
    </Confirm>
  );
}

function Line({ who, low, high, note, action, open }: { who: Who; low: number; high: number; note: string; action: string | null; open: () => void }) {
  const { i18n: { t } } = useUi();
  return (
    <li>
      <div>
        <p><Link to={href.player(who.player.id)}>{who.player.name}</Link> <Position code={who.player.position} /></p>
        <p className="hint">{t('transfers.years', { n: who.player.age })}, {t('family.level', { low, high })}</p>
        <p className="hint">{note}</p>
      </div>
      {action && <Button aria-label={`${action}: ${who.player.name}`} onClick={open}>{action}</Button>}
    </li>
  );
}

export function FamilyPanel({ clubId, mine, onChange }: { clubId: string; mine: MyClub | undefined; onChange: () => unknown }) {
  const { i18n } = useUi(), { t } = i18n;
  const query = useQuery('getFamilyTargets', { params: { clubId } }, WORLD_REFRESH), [who, pick] = useState<Who | null>(null), [all, setAll] = useState(false), [home, setHome] = useState(false);
  const reload = async () => { await Promise.all([query.reload(), onChange()]); };
  return (
    <Loaded query={query}>
      {(data) => {
        const waiting = data.offers.filter((o) => o.received && o.outcome === 'pending'), past = data.offers.filter((o) => !(o.received && o.outcome === 'pending'));
        const shown = all ? data.targets : data.targets.slice(0, SHOWN), own = home ? data.own : data.own.slice(0, SHOWN);
        return (
          <div className="stack">
            <p className="hint">{t('family.rule')}</p>
            {waiting.map((o) => (
              <Notice key={`${o.player.id}-${o.to.id}`} kind="info">
                <p><strong>{t('family.wants', { club: o.to.name, player: o.player.name })}</strong></p>
                <p>{t('family.answerBy', { day: i18n.day(o.decideOn) })}</p>
              </Notice>
            ))}
            <Panel title={t('family.own')}>
              {data.own.length === 0 ? <Empty title={t('family.own')}><p>{t('family.noOwn')}</p></Empty> : (
                <ul className="families">{own.map((x) => {
                  const boy: Who = { player: x.player, years: x.yearsToPay, compensation: '0', home: true };
                  return <Line key={x.player.id} who={boy} low={x.levelLow} high={x.levelHigh} open={() => pick(boy)} action={x.kept.length ? null : t('family.keep')}
                    note={x.kept.length ? t('family.kept', { items: i18n.names(x.kept.map((k) => t(`family.item.${k}`).toLocaleLowerCase(i18n.locale))) }) : t('family.unkept')} />;
                })}</ul>
              )}
              {data.own.length > own.length && <div className="actions"><Button onClick={() => setHome(true)}>{t('drill.all', { n: data.own.length })}</Button></div>}
            </Panel>
            <Panel title={t('family.others')}>
              {data.targets.length === 0 ? <p className="hint">{t('family.noTargets')}</p> : (
                <ul className="families">{shown.map((x) => {
                  const boy: Who = { player: x.player, years: x.yearsToPay, compensation: x.compensationCents, home: false };
                  return <Line key={x.player.id} who={boy} low={x.levelLow} high={x.levelHigh} open={() => pick(boy)} action={t('family.offer')} note={t('family.from', { club: x.club.name, value: i18n.money(x.compensationCents) })} />;
                })}</ul>
              )}
              {data.targets.length > shown.length && <div className="actions"><Button onClick={() => setAll(true)}>{t('drill.all', { n: data.targets.length })}</Button></div>}
            </Panel>
            {past.length > 0 && (
              <Panel title={t('family.history')}>
                <ul className="families">{past.map((o) => (
                  <li key={`${o.player.id}-${o.to.id}-${o.madeOn}`}><div>
                    <p><Link to={href.player(o.player.id)}>{o.player.name}</Link></p>
                    <p className="hint">{o.received ? t('family.fromThem', { club: o.to.name }) : t('family.toThem', { club: o.from.name })}</p>
                    <p>{t(`family.state.${o.outcome}`, { day: i18n.day(o.decideOn) })}{o.reason ? ` ${t(`family.reason.${o.reason}`)}` : ''}</p>
                  </div></li>
                ))}</ul>
              </Panel>
            )}
            {who && <Offer clubId={clubId} who={who} data={data} mine={mine} reload={reload} onClose={() => pick(null)} />}
          </div>
        );
      }}
    </Loaded>
  );
}
