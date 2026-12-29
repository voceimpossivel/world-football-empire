import { useEffect, useState } from 'react';
import { ApiError } from '../api/client.ts';
import { useUi } from '../app/context.tsx';
import { useAction, useNow, useQuery } from '../app/data.ts';
import { useMe } from '../app/me.tsx';
import { SLOTS, draftOf, fillByPosition, lineupProblems, place, type Draft, type LineupData, type SquadPlayer } from '../app/game.ts';
import { Button, Check, Failure, Loaded, Notice, Panel, Range, Select } from '../ui/kit.tsx';

/** Vem do clube, que relê sozinho: a escalação não relê enquanto a pessoa edita. */
type Deadline = LineupData['deadline'];

/** Rascunhos não salvos por conta e equipe: trocar de tela não perde o trabalho, e quem entra depois não vê o de outra pessoa. */
const drafts = new Map<string, Draft>();
const FORMATIONS = ['4-4-2', '4-3-3', '3-5-2'] as const;
const ORDERS = ['line', 'width', 'intensity'] as const;

function PlayerSelect({ label, slot, value, squad, disabled, problem, onPick }: { label: string; slot: string | null; value: string | null; squad: SquadPlayer[]; disabled: boolean; problem: string | undefined; onPick: (id: string | null) => void }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const id = `slot-${label.replace(/\W+/g, '-')}`;
  const fit = (p: SquadPlayer) => (slot === null || p.position === slot ? 0 : p.secondaryPositions.includes(slot) ? 1 : 2);
  const groups = slot === null ? [t('lineup.group.all')] : [t('lineup.group.position'), t('lineup.group.secondary'), t('lineup.group.others')];
  const now = squad.find((p) => p.id === value);
  const note = (p: SquadPlayer) => `${i18n.code('position.short', p.position)}${p.condition === null ? '' : `, ${i18n.percent(p.condition)}`}${p.injury ? `, ${t('injury.injured')}` : ''}`;
  return (
    <div className="slot">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value ?? ''} disabled={disabled} aria-invalid={problem ? true : undefined} aria-describedby={problem ? `${id}-p` : undefined} onChange={(e) => onPick(e.target.value || null)}>
        <option value="">{t('lineup.nobody')}</option>
        {value !== null && !now && <option value={value}>{t('lineup.outside')}</option>}
        {groups.map((g, i) => { const list = squad.filter((p) => fit(p) === i); return list.length > 0 && <optgroup key={g} label={g}>{list.map((p) => <option key={p.id} value={p.id}>{`${p.name} (${note(p)})`}</option>)}</optgroup>; })}
      </select>
      {now && <p className="slot-note">{note(now)}</p>}
      {problem && <p className="field-error" id={`${id}-p`}>{i18n.code('lineup.problem', problem)}</p>}
    </div>
  );
}

function Editor({ teamId, deadline, saved, squad, reload }: { teamId: string; deadline: Deadline; saved: LineupData; squad: SquadPlayer[]; reload: () => Promise<void> }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const kept = `${useMe().profile.id} ${teamId}`;
  const [draft, set] = useState<Draft>(() => drafts.get(kept) ?? draftOf(saved));
  // Uma escalação mais nova chegou: sem mudanças pendentes, a tela passa para ela; com mudanças, vira conflito.
  const [seen, setSeen] = useState(saved.version);
  if (seen !== saved.version) { setSeen(saved.version); if (!drafts.has(kept)) set(draftOf(saved)); }
  const [problems, setProblems] = useState<Map<string, string>>(new Map());
  const { busy, error, run, clear } = useAction();
  // Enquanto salva, nada muda na tela: a resposta substitui o rascunho inteiro.
  const locked = !saved.canEdit || busy;
  const dirty = JSON.stringify({ ...draft, version: 0 }) !== JSON.stringify({ ...draftOf(saved), version: 0 });
  useEffect(() => {
    if (dirty) drafts.set(kept, draft); else drafts.delete(kept);
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [kept, draft, dirty]);

  const change = (next: Draft) => { set(next); setProblems(new Map()); clear(); };
  const reset = (to: LineupData) => { change(draftOf(to)); drafts.delete(kept); };
  const now = useNow();
  const missing = draft.starters.filter((p) => p === null).length;
  const conflict = draft.version < saved.version || (error instanceof ApiError && error.code === 'version_conflict');
  // Sem nada mudado, valem os avisos do que está salvo; mudou, valem os da última tentativa de salvar.
  const why = (group: 'starters' | 'bench', i: number) => problems.get(`${group}.${i}`) ?? (dirty ? undefined : saved[group][i]?.problem ?? undefined);

  const save = async () => {
    const bench = draft.bench.flatMap((p, i) => (p === null ? [] : [[p, i] as const]));
    const ok = await run(async (call) => {
      try {
        const next = await call('putLineup', { params: { teamId }, body: { version: draft.version, starters: draft.starters as string[], bench: bench.map(([p]) => p), orders: draft.orders } });
        reset(next);
        await reload();
      } catch (e) {
        // O servidor numera só as reservas enviadas; aqui voltam para o lugar na tela.
        if (e instanceof ApiError) setProblems(new Map([...lineupProblems(e.fields)].map(([at, w]) => [at.startsWith('bench.') ? `bench.${bench[Number(at.slice(6))]?.[1]}` : at, w])));
        throw e;
      }
    });
    if (ok) say(t('lineup.saved'));
  };

  const select = (group: 'starters' | 'bench', i: number, label: string, slot: string | null) => (
    <PlayerSelect key={`${group}${i}`} label={label} slot={slot} value={draft[group][i] ?? null} squad={squad} disabled={locked} problem={why(group, i)} onPick={(p) => change(place(draft, group, i, p))} />
  );
  // Duas vagas iguais precisam de nomes diferentes: "Zagueiro 1" e "Zagueiro 2".
  const slotLabel = (slot: string, i: number) => { const same = SLOTS.flatMap((s, k) => (s === slot ? [k] : [])); return i18n.code('position', slot) + (same.length > 1 ? ` ${same.indexOf(i) + 1}` : ''); };

  return (
    <div className="stack">
      {!saved.version && <Notice kind="info"><p>{t('lineup.none')}</p></Notice>}
      {!saved.canEdit && <Notice kind="info"><p>{t('lineup.readOnly')}</p></Notice>}
      {deadline?.closeAt && <p>{Date.parse(deadline.closeAt) > now ? t('lineup.deadline', { day: i18n.day(deadline.day), at: i18n.at(deadline.closeAt, now), left: i18n.left(deadline.closeAt, now) }) : t('lineup.closing', { day: i18n.day(deadline.day) })}</p>}
      {conflict && <Notice kind="error"><p>{t('lineup.conflict')}</p><Button onClick={() => { reset(saved); void reload(); }}>{t('lineup.loadCurrent')}</Button></Notice>}
      <Panel title={t('lineup.starters')} aside={saved.updatedAt && <p className="hint">{t('lineup.updated', { who: saved.updatedBy ?? '–', when: i18n.dateTime(saved.updatedAt) })}</p>}>
        <div className="field-map">{SLOTS.map((s, i) => select('starters', i, slotLabel(s, i), s))}</div>
        {saved.canEdit && <div className="actions"><Button busy={busy} onClick={() => change(fillByPosition(draft, squad))}>{t('lineup.fill')}</Button><p className="hint">{t('lineup.fillHint')}</p></div>}
      </Panel>
      <Panel title={t('lineup.bench')}><div className="bench">{draft.bench.map((_, i) => select('bench', i, t('lineup.reserve', { n: i + 1 }), null))}</div></Panel>
      <Panel title={t('lineup.orders')}>
        <p className="hint">{t('lineup.ordersHint')}</p>
        <Select label={t('lineup.formation')} hint={t('lineup.formationHint')} disabled={locked} value={draft.orders.formation ?? ''} options={[['', t('lineup.default')], ...FORMATIONS.map((f) => [f, f] as const)]}
          onChange={(f) => change({ ...draft, orders: { ...draft.orders, formation: f || null } })} />
        {ORDERS.map((o) => { const v = draft.orders[o], put = (n: number | null) => change({ ...draft, orders: { ...draft.orders, [o]: n } }); return (
          <fieldset key={o} className="order" disabled={locked}>
            <legend className="sr">{t(`lineup.${o}`)}</legend>
            <Check label={t('lineup.set', { order: t(`lineup.${o}`) })} hint={t(`lineup.${o}Hint`)} checked={v !== null} onChange={(on) => put(on ? 50 : null)} />
            {v !== null && <Range label={t(`lineup.${o}`)} value={v} onChange={put} />}
          </fieldset>
        ); })}
      </Panel>
      {saved.canEdit && (
        <div className="save-bar">
          {!conflict && <Failure error={error} />}
          {missing > 0 && <p id="lineup-missing">{t('lineup.missing', { n: missing })}</p>}
          <div className="actions">
            <Button kind="primary" busy={busy} disabled={!dirty || missing > 0 || conflict} aria-describedby={missing ? 'lineup-missing' : undefined} onClick={() => void save()}>{t('lineup.save')}</Button>
            {dirty && <Button busy={busy} onClick={() => reset(saved)}>{t('lineup.discard')}</Button>}
          </div>
        </div>
      )}
    </div>
  );
}

export function LineupSection({ teamId, deadline }: { teamId: string; deadline: Deadline }) {
  // Sem releitura automática: a tela não muda debaixo de quem edita. Um conflito aparece ao salvar.
  const lineup = useQuery('getLineup', { params: { teamId } }), squad = useQuery('getSquad', { params: { teamId } });
  return <Loaded query={lineup}>{(saved) => <Loaded query={squad}>{({ players }) => <Editor teamId={teamId} deadline={deadline} saved={saved} squad={players} reload={lineup.reload} />}</Loaded>}</Loaded>;
}
