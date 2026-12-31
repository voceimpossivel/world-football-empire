import { useEffect, useMemo, useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { levelOf } from '../app/academy.ts';
import { useUi } from '../app/context.tsx';
import { useQuery } from '../app/data.ts';
import type { Attribute } from '../app/game.ts';
import { WORLD_REFRESH, useMe } from '../app/me.tsx';
import { ordered } from './advice.tsx';
import { Button, Dialog, Field, Notice, Select } from './kit.tsx';
import './advice.css';

interface Span { low: number; high: number }
type Mine = Routes['getSquad']['response']['players'][number];
/** O que se sabe de um atleta para a comparação. De fora do clube só há o que o observador enxergou: nada aqui é inventado. */
interface Side {
  id: string; name: string; position: string; age: number; ours: boolean;
  level: Span | null; may: Span | null; attributes: Mine['attributes'] | null; condition: number | null;
  wage: string | null; until: string | null; fee: string | null;
}
type Report = (s: Side) => void;
const exact = (n: number): Span => ({ low: n, high: n });

function usePlayer(id: string, clubId: string) {
  const p = useQuery('getPlayer', { params: { playerId: id } }, WORLD_REFRESH).data;
  return p && { p, ours: p.club?.id === clubId && p.team !== null };
}
function Load({ id, clubId, sees, onData }: { id: string; clubId: string; sees: { contracts: boolean; transfers: boolean }; onData: Report }) {
  const x = usePlayer(id, clubId);
  if (!x) return null;
  const may = x.p.potentialEstimates.find((e) => e.clubId === clubId) ?? null;
  const base = { id, name: x.p.name, position: x.p.position, age: x.p.age, ours: x.ours, may: may && { low: may.low, high: may.high }, level: null, attributes: null, condition: null, wage: null, until: null, fee: null };
  if (x.ours) return <Ours base={base} teamId={x.p.team!.id} clubId={clubId} contracts={sees.contracts} onData={onData} />;
  return sees.transfers ? <Outside base={base} clubId={clubId} onData={onData} /> : <Tell side={base} onData={onData} />;
}
function Tell({ side, onData }: { side: Side; onData: Report }) {
  const key = JSON.stringify(side);
  useEffect(() => onData(JSON.parse(key) as Side), [key, onData]);
  return null;
}
function Ours({ base, teamId, clubId, contracts, onData }: { base: Side; teamId: string; clubId: string; contracts: boolean; onData: Report }) {
  const man = useQuery('getSquad', { params: { teamId } }, WORLD_REFRESH).data?.players.find((y) => y.id === base.id);
  if (!man) return null;
  const n = levelOf(man), side = { ...base, level: n === null ? null : exact(Math.round(n)), attributes: man.attributes, condition: man.condition, until: man.contract?.endsOn ?? null };
  return contracts ? <Paid side={side} clubId={clubId} onData={onData} /> : <Tell side={side} onData={onData} />;
}
function Paid({ side, clubId, onData }: { side: Side; clubId: string; onData: Report }) {
  const d = useQuery('getClubContracts', { params: { clubId } }, WORLD_REFRESH).data;
  if (!d) return null;
  const c = d.contracts.find((y) => y.player.id === side.id && y.startsOn <= d.currentDay);
  return <Tell side={{ ...side, wage: c?.wageCentsMonth ?? null, until: c?.endsOn ?? side.until }} onData={onData} />;
}
function Outside({ base, clubId, onData }: { base: Side; clubId: string; onData: Report }) {
  const d = useQuery('getTransferTargets', { params: { clubId }, query: { name: base.name, limit: '50' } }, WORLD_REFRESH).data;
  if (!d) return null;
  const x = d.players.find((y) => y.id === base.id);
  return <Tell side={{ ...base, level: x?.level ?? null, wage: x?.guideWageCentsMonth ?? null, fee: x?.guideFeeCents ?? null }} onData={onData} />;
}

interface Choice { id: string; label: string }
function Roster({ teamId, onData }: { teamId: string; onData: (teamId: string, list: Choice[]) => void }) {
  const { i18n } = useUi();
  const d = useQuery('getSquad', { params: { teamId } }).data;
  const list = useMemo(() => d?.players.map((p) => ({ id: p.id, label: `${p.name}, ${i18n.code('position.short', p.position)}, ${i18n.code('academy.step', d.category)}` })), [d, i18n]);
  useEffect(() => { if (list) onData(teamId, list); }, [list, teamId, onData]);
  return null;
}
function Market({ clubId, name, onData }: { clubId: string; name: string; onData: (list: Choice[]) => void }) {
  const { i18n } = useUi();
  const d = useQuery('getTransferTargets', { params: { clubId }, query: { name, limit: '15' } }).data;
  const list = useMemo(() => d?.players.map((p) => ({ id: p.id, label: `${p.name}, ${i18n.code('position.short', p.position)}, ${p.club?.name ?? i18n.t('compare.free')}` })), [d, i18n]);
  useEffect(() => { if (list) onData(list); }, [list, onData]);
  return null;
}

/** Botão que abre a comparação do atleta com outro: da casa ou do mercado. */
export function CompareWith({ playerId, name, universeId, clubId, short }: { playerId: string; name: string; universeId?: string; clubId?: string; /** Na linha do elenco o nome do atleta já está à vista. */ short?: boolean }) {
  const { i18n: { t } } = useUi();
  // Só um clube do mesmo mundo do atleta: quem joga em dois mundos tem um em cada.
  const club = useMe().clubs.find((c) => (clubId ? c.id === clubId : c.universeId === universeId) && c.permissions.includes('squad.view'));
  const [open, set] = useState(false);
  if (!club) return null;
  return (
    <>
      <Button className="compare-open" aria-label={short ? t('compare.withOf', { name }) : undefined} onClick={() => set(true)}>{t('compare.with')}</Button>
      {open && <Versus clubId={club.id} permissions={club.permissions} first={playerId} onClose={() => set(false)} />}
    </>
  );
}

function Versus({ clubId, permissions, first, onClose }: { clubId: string; permissions: readonly string[]; first: string; onClose: () => void }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const sees = { contracts: permissions.includes('contracts.view'), transfers: permissions.includes('transfers.view') };
  const teams = useQuery('getClub', { params: { clubId } }).data?.teams ?? [];
  const [other, pick] = useState(''), [a, setA] = useState<Side>(), [b, setB] = useState<Side>();
  const [rosters, setRosters] = useState<Record<string, Choice[]>>({}), [found, setFound] = useState<Choice[]>([]), [name, type] = useState('');
  const [addRoster] = useState(() => (id: string, list: Choice[]) => setRosters((r) => ({ ...r, [id]: list })));
  const ours = teams.flatMap((x) => rosters[x.id] ?? []).filter((x) => x.id !== first), outside = found.filter((x) => x.id !== first && !ours.some((y) => y.id === x.id));
  const searching = name.trim().length >= 3;
  const right = b && b.id === other ? b : undefined;
  return (
    <Dialog title={t('compare.title')} onClose={onClose} className="compare-box">
      {teams.map((x) => <Roster key={x.id} teamId={x.id} onData={addRoster} />)}
      <Load id={first} clubId={clubId} sees={sees} onData={setA} />
      {other && <Load key={other} id={other} clubId={clubId} sees={sees} onData={setB} />}
      {sees.transfers && <Field label={t('compare.search')} value={name} onChange={(e) => type(e.target.value)} autoComplete="off" />}
      {sees.transfers && searching && <Market clubId={clubId} name={name.trim()} onData={setFound} />}
      <Select label={t('compare.second')} value={other} onChange={pick}
        options={[['', t('compare.choose')]]}
        groups={[...(searching && outside.length ? [[t('compare.market'), outside.map((x) => [x.id, x.label] as const)] as const] : []), [t('compare.mine'), ours.map((x) => [x.id, x.label] as const)] as const]} />
      {a && right ? <Table a={a} b={right} /> : <p className="hint" role="status">{other ? t('app.loading') : t('compare.hint')}</p>}
    </Dialog>
  );
}

function Table({ a, b }: { a: Side; b: Side }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const span = (s: Span) => (s.low === s.high ? String(s.low) : t('academy.between', { low: s.low, high: s.high }));
  // Só há melhor quando as faixas não se cruzam.
  const higher = (x: Span | null, y: Span | null) => !!x && !!y && x.low > y.high;
  type Row = [string, (s: Side) => string | null, (x: Side, y: Side) => boolean];
  const number = (label: string, value: (s: Side) => Span | null): Row => [label, (s) => { const v = value(s); return v && span(v); }, (x, y) => higher(value(x), value(y))];
  const rows: Row[] = [
    number(t('advice.level'), (s) => s.level),
    number(t('compare.may'), (s) => s.may),
    [t('squad.age'), (s) => String(s.age), (x, y) => x.age < y.age],
    [t('squad.position'), (s) => i18n.code('position.short', s.position), () => false],
    ...(a.attributes && b.attributes ? ordered(a.position).filter((k) => k !== 'goalkeeping' || a.position === 'GK' || b.position === 'GK').map((k: Attribute) => number(t(`attribute.${k}`), (s) => (s.attributes ? exact(s.attributes[k]) : null))) : []),
    number(t('advice.condition'), (s) => (s.condition === null ? null : exact(Math.round(s.condition * 100)))),
    [t('squad.wage'), (s) => (s.wage === null ? null : s.ours ? i18n.money(s.wage) : t('compare.about', { value: i18n.money(s.wage) })), (x, y) => x.ours && y.ours && x.wage !== null && y.wage !== null && BigInt(x.wage) < BigInt(y.wage)],
    [t('squad.contractEnds'), (s) => s.until && i18n.day(s.until), (x, y) => x.until !== null && y.until !== null && x.until > y.until],
    ...(a.fee || b.fee ? [[t('transfers.guide'), (s: Side) => s.fee && i18n.money(s.fee), () => false] as Row] : []),
  ];
  return (
    <>
      {a.position !== b.position && <Notice kind="info"><p>{t('compare.positions', { a: i18n.code('position', a.position), b: i18n.code('position', b.position), name: a.name })}</p></Notice>}
      <dl className="face-off">
        <div className="face-names"><dt><span className="sr">{t('player.attribute')}</span></dt><dd>{a.name}</dd><dd>{b.name}</dd></div>
        {rows.map(([label, show, better]) => <div key={label}><dt>{label}</dt>{([[a, b], [b, a]] as const).map(([x, y]) => <dd key={x.id} data-best={better(x, y) || undefined}>{show(x) ?? '–'}{better(x, y) && <span className="sr"> {t('compare.better')}</span>}</dd>)}</div>)}
      </dl>
      <p className="hint">{t('compare.key')}</p>
      {(!a.ours || !b.ours) && <p className="hint">{t('compare.outside')}</p>}
    </>
  );
}
