import { PendingMove, hasPendingMove } from '../ui/pending-move.tsx';
import { useState, type ReactNode } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { SENIOR_AGE } from '../app/academy.ts';
import { useUi } from '../app/context.tsx';
import { useAction, useQuery } from '../app/data.ts';
import { Link } from '../app/context.tsx';
import { href } from '../app/paths.ts';
import { WORLD_REFRESH, useMe, type MyClub } from '../app/me.tsx';
import { Morale, moraleBand } from '../ui/morale.tsx';
import { ForSale } from '../ui/for-sale.tsx';
import { Button, Failure, Notice, Panel } from '../ui/kit.tsx';
import { Release, Renew } from './contracts.tsx';
import { Alerts, Care } from './daily.tsx';
import { LOAN_AGE, LendButton } from './loans.tsx';
import { MoveButton, targets } from './move.tsx';

type Player = Routes['getPlayer']['response'];

/** Que parte da folha do clube o salário dele ocupa: é o que se leva para a conversa de renovação. Só no profissional. */
function useShare(clubId: string, c: Contract | undefined): string | null {
  const { i18n } = useUi();
  const all = useQuery('getClubContracts', { params: { clubId } }, WORLD_REFRESH).data?.wagesCentsMonth;
  if (!c || c.category !== 'men_first' || c.loanedFrom || !all || !Number(all)) return null;
  const part = Number(c.wageCentsMonth) / Number(all);
  return i18n.t(part < 0.01 ? 'wage.shareSmall' : 'wage.share', { share: i18n.percent(part), total: i18n.money(all) });
}

/** O contrato de hoje e o que ele permite: renovar, emprestar e dispensar. `children` são os botões que não dependem dele. */
function Terms({ p, clubId, reload, move, children }: { p: Player; clubId: string; reload: () => Promise<unknown>; move: ReactNode; children: ReactNode }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const query = useQuery('getClubContracts', { params: { clubId } }, WORLD_REFRESH), [doing, set] = useState<'renew' | 'release' | null>(null), d = query.data;
  const c = d?.contracts.find((x) => x.player.id === p.id && x.startsOn <= d.currentDay), close = () => set(null);
  const done = async () => { await Promise.all([query.reload(), reload()]); };
  const share = useShare(clubId, c);
  const { say } = useUi(), listing = useAction();
  const list = async () => {
    const listed = !c!.listed;
    if (await listing.run(async (call) => { await call('listPlayer', { params: { clubId }, body: { playerId: p.id, listed } }); await query.reload(); })) say(t(listed ? 'contracts.listedDone' : 'contracts.unlistedDone', { player: p.name }));
  };
  return (
    <>
      {c && <dl className="facts"><div><dt>{t(c.player.age < SENIOR_AGE ? 'formation.until' : 'contracts.until')}</dt><dd>{i18n.day(c.endsOn)}</dd></div><div><dt>{t(c.player.age < SENIOR_AGE ? 'formation.grant' : 'transfers.wage')}</dt><dd>{i18n.money(c.wageCentsMonth)}</dd></div></dl>}
      {share && <p className="hint">{share}</p>}
      <div className="actions">
        {children}{!c?.loanedFrom && move}
        {c?.loanedFrom && <p className="hint">{t('contracts.loanedFrom', { club: c.loanedFrom.name })}</p>}{c && !c.loanedFrom && d?.canManage && <>
          {c.category === 'men_first' && <Button disabled={listing.busy} onClick={() => void list()}>{t(c.listed ? 'contracts.unlist' : 'contracts.list')}</Button>}
          <Button onClick={() => set('renew')}>{t(c.player.age < SENIOR_AGE ? 'formation.renew' : 'contracts.renew')}</Button>
          {c.player.age >= LOAN_AGE && <LendButton clubId={clubId} who={{ id: p.id, name: p.name, contractId: c.contractId }} onDone={done} />}
          {c.severanceCents !== null && <Button kind="danger" onClick={() => set('release')}>{t('contracts.release')}</Button>}
        </>}
      </div>
      <Failure error={listing.error} />
      {c?.listed && <ForSale clubId={clubId} playerId={p.id} since={c.listedOn} today={d!.currentDay} />}
      {c && doing === 'renew' && <Renew clubId={clubId} c={c} today={d!.currentDay} reload={done} onClose={close} />}
      {c && c.severanceCents !== null && doing === 'release' && <Release clubId={clubId} c={c} reload={done} onClose={close} />}
    </>
  );
}

function Desk({ p, club, team, mine, reload }: { p: Player; club: { id: string }; team: NonNullable<Player['team']>; mine: MyClub; reload: () => Promise<void> }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const life = useQuery('getSquadLife', { params: { teamId: team.id } }, WORLD_REFRESH), clubNow = useQuery('getClub', { params: { clubId: club.id } }).data, teams = clubNow?.teams ?? [], today = clubNow?.currentDay ?? '', [caring, care] = useState(false);
  const man = life.data?.players.find((x) => x.playerId === p.id), to = targets(mine, teams, team.category), done = async () => { await Promise.all([life.reload(), reload()]); };
  const look = man && <Button kind="primary" onClick={() => care(true)}>{t('manage.care')}</Button>;
  // O servidor não muda de equipe quem está aqui emprestado: Terms esconde este botão.
  const moving = hasPendingMove(p.id, today);
  const move = moving ? null : <MoveButton clubId={club.id} who={{ id: p.id, name: p.name, teamId: team.id, category: team.category, age: p.age, birthDate: p.birthDate }} to={to} onDone={done} rule />;
  return (
    <div id="manage"><Panel title={t('manage.title')}>
      <PendingMove playerId={p.id} today={today} />
      {!man && <Failure error={life.error} retry={life.reload} />}
      {man && <>
        <Alerts p={man} />
        <dl className="facts">
          <div><dt>{t('squad.morale')}</dt><dd>{man.morale === null ? '–' : <Morale value={man.morale} />}</dd></div>
          <div><dt>{t('squad.condition')}</dt><dd>{man.condition === null ? '–' : i18n.percent(man.condition)}</dd></div>
          <div><dt>{t('daily.minutes7')}</dt><dd>{i18n.number(man.load.minutes7)}</dd></div>
          <div><dt>{t('daily.role')}</dt><dd>{man.role.promised ? t(`daily.role.${man.role.promised}`) : t('daily.roleNone')}</dd></div>
        </dl>
        {man.role.place && (() => {
          // A promessa de vaga à vista: quantos jogos como titular até agora, quantos ele precisa (metade dos jogos) e o prazo.
          const pl = man.role.place, need = Math.ceil(pl.games / 2), missing = Math.max(0, need - pl.starts);
          const key = pl.state === 'kept' ? 'place.kept' : pl.state === 'broken' ? 'place.broken' : pl.games === 0 ? 'place.none' : pl.rate < 0.5 && pl.games >= 4 ? 'place.atRisk' : 'place.waiting';
          const text = t(key, { starts: pl.starts, games: pl.games, need, missing, until: i18n.day(pl.until) });
          return key === 'place.broken' || key === 'place.atRisk' ? <Notice kind="error"><p>{text}</p></Notice> : <p className="hint">{text}</p>;
        })()}
      </>}
      {mine.permissions.includes('contracts.view') ? <Terms p={p} clubId={club.id} reload={reload} move={move}>{look}</Terms> : <div className="actions">{look}{move}</div>}
      {caring && man && <Care p={man} life={life.data!} reload={done} onClose={() => care(false)} />}
    </Panel></div>
  );
}

/** No alto da ficha, sem rolar: como está, quanto custa e o que fazer. Os botões de decidir continuam na Gestão. */
export function Quick({ p }: { p: Player }) {
  const mine = useMe().clubs.find((c) => c.id === p.club?.id);
  if (!mine?.permissions.includes('squad.view') || !p.team || p.retired) return null;
  return <Summary key={p.team.id} p={p} mine={mine} teamId={p.team.id} />;
}
function Summary({ p, mine, teamId }: { p: Player; mine: MyClub; teamId: string }) {
  return mine.permissions.includes('contracts.view') ? <Paid p={p} clubId={mine.id} teamId={teamId} /> : <Glance p={p} clubId={mine.id} teamId={teamId} />;
}
type Contract = Routes['getClubContracts']['response']['contracts'][number];
function Paid({ p, clubId, teamId }: { p: Player; clubId: string; teamId: string }) {
  const d = useQuery('getClubContracts', { params: { clubId } }, WORLD_REFRESH).data;
  return <Glance p={p} clubId={clubId} teamId={teamId} contract={d?.contracts.find((x) => x.player.id === p.id && x.startsOn <= d.currentDay)} />;
}
/** Abaixo disto o auxiliar também o poria para descansar. */
const TIRED = 0.75;
function Glance({ p, clubId, teamId, contract: c }: { p: Player; clubId: string; teamId: string; contract?: Contract | undefined }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const man = useQuery('getSquadLife', { params: { teamId } }, WORLD_REFRESH).data?.players.find((x) => x.playerId === p.id);
  const share = useShare(clubId, c);
  if (!man) return null;
  const own = c && !c.loanedFrom;
  // O que mais pesa primeiro; uma frase só.
  const advice = man.injured ? 'injured' : own && c.will === 'refuses' ? 'refuses' : own && c.endsThisSeason ? 'ending' : man.condition !== null && man.condition < TIRED ? 'tired' : man.morale !== null && ['low', 'down'].includes(moraleBand(man.morale)) ? 'unhappy' : 'fine';
  return (
    <div className="quick">
      <dl>
        <div><dt>{t('squad.condition')}</dt><dd>{man.injured ? t('injury.injured') : man.condition === null ? '–' : i18n.percent(man.condition)}</dd></div>
        <div><dt>{t('squad.morale')}</dt><dd>{man.morale === null ? '–' : <Morale value={man.morale} />}</dd></div>
        {c && <><div><dt>{t(c.player.age < SENIOR_AGE ? 'formation.grant' : 'quick.wage')}</dt><dd>{i18n.money(c.wageCentsMonth)}</dd></div><div><dt>{t(c.player.age < SENIOR_AGE ? 'formation.until' : 'contracts.until')}</dt><dd>{i18n.day(c.endsOn)}</dd></div></>}
      </dl>
      {share && <p>{share}</p>}
      {c?.renewal && <p>{t('academy.renewalAsk', { value: i18n.money(c.renewal.wageCentsMonth), n: c.renewal.seasons })}</p>}
      {c?.renewal && Number(c.renewal.wageCentsMonth) < Number(c.wageCentsMonth) && <p className="hint">{t('contracts.renewLess')}</p>}
      {own && (c.will === 'hesitant' || c.will === 'refuses') && c.willReason && <p className="quick-why">{t(`contracts.will.${c.will}`, { reason: i18n.code('deal.reason', c.willReason) })}</p>}
      {own && c.nextClub && <p className="quick-why">{t('contracts.will.gone', { club: c.nextClub.name })}</p>}
      {own && c.suitors.map((s) => <p key={s.clubId} className="quick-why">{t('contracts.will.suitor', { club: s.name, day: i18n.day(s.decidesOn) })}</p>)}
      <p className="quick-advice" data-urgent={advice !== 'fine' || undefined}>{t(advice === 'ending' && c!.player.age < SENIOR_AGE ? 'formation.ending' : `quick.${advice}`)}</p>
      <div className="actions">
        <button type="button" className="btn primary" onClick={() => document.getElementById('manage')?.scrollIntoView()}>{t(c?.category === 'men_first' && !c.loanedFrom ? 'quick.decide' : 'quick.manage')}</button>
        <Link className="btn" to={href.club(clubId, 'lineup')}>{t('quick.lineup')}</Link>
      </div>
    </div>
  );
}

/** Tudo o que se decide sobre um atleta do próprio clube, na página dele. Cada botão só aparece a quem pode. */
export function Manage({ p, reload }: { p: Player; reload: () => Promise<void> }) {
  const mine = useMe().clubs.find((c) => c.id === p.club?.id);
  if (!mine?.permissions.includes('squad.view') || !p.club || !p.team || p.retired) return null;
  return <Desk key={p.team.id} p={p} club={p.club} team={p.team} mine={mine} reload={reload} />;
}
