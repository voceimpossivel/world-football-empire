import { rememberMove } from '../ui/pending-move.tsx';
import { useState } from 'react';
import { Link, useUi } from '../app/context.tsx';
import { href } from '../app/paths.ts';
import { useAction, useQuery } from '../app/data.ts';
import { LADDER, SENIOR_AGE, nextStep, tooOld } from '../app/academy.ts';
import type { MyClub } from '../app/me.tsx';
import { Button, Confirm, Select } from '../ui/kit.tsx';

export interface Mover { id: string; name: string; teamId: string; category: string; age: number; birthDate: string }
export interface TeamRef { id: string; category: string }

/** Equipes para onde o cargo deixa levar o atleta: o coordenador da base só mexe entre as de base. */
export function targets(club: MyClub | undefined, teams: readonly TeamRef[], from: string): TeamRef[] {
  const all = club?.permissions.includes('squad.move') ?? false, youth = club?.permissions.includes('squad.move_youth') ?? false;
  if (!all && (!youth || from === 'men_first')) return [];
  return LADDER.flatMap((c) => teams.filter((x) => x.category === c && c !== from && (all || c !== 'men_first')));
}

export function MoveDialog({ clubId, who, to: options, onDone, onClose }: { clubId: string; who: Mover; to: readonly TeamRef[]; onDone: () => Promise<unknown>; onClose: () => void }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const [picked, setTo] = useState<string>();
  const { busy, error, run } = useAction();
  const academy = useQuery('getAcademy', { params: { clubId } }).data;
  // O dia do mundo diz o ano: quem passa da idade neste ano sai da lista, mesmo antes do aniversário.
  const born = academy ? Number(academy.currentDay.slice(0, 4)) - Number(who.birthDate.slice(0, 4)) : who.age;
  const allowed = options.filter((x) => !tooOld(x.category, born)), list = allowed.length ? allowed : options;
  const to = (list.find((x) => x.id === picked) ?? list.find((x) => x.category === nextStep(who.category)) ?? list[0]!).id;
  const team = academy?.teams.find((x) => x.teamId === to), full = team !== undefined && team.size >= team.maximum;
  const confirm = async () => {
    let lineup = false;
    let starts = '';
    if (!(await run(async (call) => { const res = await call('movePlayer', { params: { clubId, playerId: who.id }, body: { fromTeamId: who.teamId, toTeamId: to } }); lineup = res.inSavedLineup; starts = res.startsOn; await onDone(); }))) return;
    const target = list.find((x) => x.id === to);
    if (target && starts) rememberMove(who.id, target.category, starts);
    say(t(lineup ? 'contracts.movedLineup' : 'contracts.moved', { player: who.name }));
    onClose();
  };
  return (
    <Confirm title={t('contracts.moveTitle', { player: who.name })} action={t('academy.moveTo', { team: i18n.code('academy.step', list.find((x) => x.id === to)!.category) })} off={full} busy={busy} error={error} onConfirm={() => void confirm()} onClose={onClose}>
      <p>{t('contracts.moveText')}</p>
      {list.length > 1 && <Select label={t('transfers.team')} value={to} options={list.map((x) => [x.id, i18n.code('category', x.category)] as const)} onChange={setTo} />}
      {team && <p className={full ? 'hint out' : 'hint'}>{t(full ? 'move.full' : 'move.room', { team: i18n.code('academy.step', team.category), n: team.size, of: team.maximum })}</p>}
    </Confirm>
  );
}

/** Botão que leva ao degrau seguinte, ou a outra equipe quando não há seguinte. Sem permissão, não aparece. */
export function MoveButton({ clubId, who, to, onDone, full, rule }: { clubId: string; who: Mover; to: readonly TeamRef[]; onDone: () => Promise<unknown>; /** Na ficha, a regra dos 16 aparece para todo garoto abaixo dela. */ rule?: boolean; /** O degrau seguinte está cheio: o motivo entra no lugar do botão. */ full?: boolean }) {
  const { i18n } = useUi();
  // Antes dos 16 ninguém entra no elenco principal: a regra fica onde estaria o botão.
  const young = who.age < SENIOR_AGE && who.category !== 'men_first';
  const fit = to.filter((x) => !tooOld(x.category, who.age) && !(young && x.category === 'men_first'));
  const why = young && (rule || nextStep(who.category) === 'men_first') ? <p className="hint">{i18n.t('move.tooYoung', { age: SENIOR_AGE })}</p> : null;
  const [open, set] = useState(false), up = fit.find((x) => x.category === nextStep(who.category));
  if (!fit.length) return why;
  if (up && full) return <p className="hint out">{i18n.t('move.fullShort', { team: i18n.code('academy.step', up.category) })}{up.category === 'men_first' && <>. <Link to={href.club(clubId, 'contracts')}>{i18n.t('move.makeRoom')}</Link></>}</p>;
  const text = up ? i18n.t('academy.promote', { team: i18n.code('academy.step', up.category) }) : i18n.t('contracts.move');
  return <>{why}<Button aria-label={`${text}: ${who.name}`} onClick={() => set(true)}>{text}</Button>{open && <MoveDialog clubId={clubId} who={who} to={fit} onDone={onDone} onClose={() => set(false)} />}</>;
}
