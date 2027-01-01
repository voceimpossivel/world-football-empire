import { useEffect, useState, type ReactNode } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { ApiError } from '../api/client.ts';
import { useUi } from '../app/context.tsx';
import { useAction, useNow, useQuery } from '../app/data.ts';
import { shirtName } from '../app/identity.ts';
import { useMe } from '../app/me.tsx';
import { FORMATIONS, alsoPlays, draftOf, fillByPosition, lineupProblems, meanCondition, place, reshape, slotsOf, spotsOf, suggest, type Draft, type Formation, type LineupData, type Spot, type SquadPlayer } from '../app/game.ts';
import { levelOf } from '../app/academy.ts';
import { matchAlerts, risky, type Man } from '../app/daily.ts';
import { Alerts } from './daily.tsx';
import { CalledUp, useCallUps, type CallUp } from './nations.tsx';
import { Advice } from '../ui/advice.tsx';
import { Unfit } from '../ui/unfit.tsx';
import { Jersey } from '../ui/athlete.tsx';
import { Position, Shirt, useClubLook } from '../ui/club.tsx';
import { Morale, moraleBand } from '../ui/morale.tsx';
import { Fresh } from '../ui/fresh.tsx';
import { Button, Check, Failure, Loaded, Notice, Panel, Range, Select } from '../ui/kit.tsx';

/** Vem do clube, que relê sozinho: a escalação não relê enquanto a pessoa edita. */
type Deadline = LineupData['deadline'];
type Suggested = Routes['getSuggestedLineup']['response'];

/** Rascunhos não salvos por conta e equipe: trocar de tela não perde o trabalho, e quem entra depois não vê o de outra pessoa. */
const drafts = new Map<string, Draft>();
const ORDERS = ['line', 'width', 'intensity'] as const;

/** O seletor nativo cobre o cartão inteiro, transparente: um toque no atleta abre a lista, e teclado e leitor de tela usam o mesmo controle. */
function PlayerSelect({ label, slot, at, value, risk, usual, squad, away, disabled, problem, onPick }: { at?: Spot | undefined; label: string; slot: string | null; value: string | null; /** Risco alto de lesão de quem está na vaga. */ risk?: Man['risk'] | undefined; /** Ânimo da maioria dos onze: só quem foge dele leva o rosto. */ usual: ReturnType<typeof moraleBand> | undefined; squad: SquadPlayer[]; away: ReadonlySet<string>; disabled: boolean; problem: string | undefined; onPick: (id: string | null) => void }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const id = `slot-${label.replace(/\W+/g, '-')}`, club = useClubLook();
  const fit = (p: SquadPlayer) => (slot === null || p.position === slot ? 0 : alsoPlays(p, slot) ? 1 : 2);
  const groups = slot === null ? [t('lineup.group.all')] : [t('lineup.group.position'), t('lineup.group.secondary'), t('lineup.group.others')];
  const now = squad.find((p) => p.id === value);
  const level = now ? levelOf(now) : null, off = now && slot && now.position !== slot ? (alsoPlays(now, slot) ? 'secondary' : 'wrong') : undefined;
  const note = (p: SquadPlayer) => `${i18n.code('position.short', p.position)}${p.attributes ? `, ${t('lineup.levelOne', { n: Math.round(levelOf(p)!) })}` : ''}${p.condition === null ? '' : `, ${i18n.percent(p.condition)}`}${p.morale !== null && moraleBand(p.morale) !== 'normal' ? `, ${t(`morale.${moraleBand(p.morale)}`)}` : ''}${p.injury ? `, ${t('injury.injured')}` : ''}${away.has(p.id) ? `, ${t('nations.out')}` : ''}`;
  return (
    <div className="slot" style={at ? { '--across': at.across, '--up': at.up } as object : undefined} data-empty={value === null || undefined} data-problem={problem ? true : undefined}>
      <label htmlFor={id} className="sr">{label}</label>
      {risk && <span className="sr">{t(`daily.risk.${risk.level}`)}</span>}
      <select id={id} value={value ?? ''} disabled={disabled} aria-invalid={problem ? true : undefined} aria-describedby={problem ? `${id}-p` : undefined} onChange={(e) => onPick(e.target.value || null)}>
        <option value="">{t('lineup.nobody')}</option>
        {value !== null && !now && <option value={value}>{t('lineup.outside')}</option>}
        {groups.map((g, i) => { const list = squad.filter((p) => fit(p) === i); return list.length > 0 && <optgroup key={g} label={g}>{list.map((p) => <option key={p.id} value={p.id}>{`${p.name} (${note(p)})`}</option>)}</optgroup>; })}
      </select>
      <div className="slot-card" aria-hidden="true">
        {level !== null && <span className="slot-level">{Math.round(level)}</span>}
        {risk && <span className="slot-risk" title={t(`daily.risk.${risk.level}`)}>!</span>}
        {now ? <Jersey id={now.id} name={now.name} club={club} keeper={(slot ?? now.position) === 'GK'} /> : <Shirt club={club} keeper={slot === 'GK'} />}
        <span className="slot-name">{now ? <><span className="wide">{shirtName(now.name)}</span><span className="tight">{shirtName(now.name, 9)}</span></> : t(value ? 'lineup.outside' : 'lineup.nobody')}</span>
        <span className="slot-meta">{slot ? <Position code={slot} /> : now && <Position code={now.position} />}{now?.condition != null && <span>{i18n.percent(now.condition)}</span>}{now?.morale != null && moraleBand(now.morale) !== (usual ?? 'normal') && <Morale value={now.morale} bare />}</span>
        {off && <span className="slot-off" data-fit={off}>{t('lineup.playsAs', { position: i18n.code('position.short', now!.position) })}</span>}
        {now?.condition != null && <Fresh value={now.condition} />}
      </div>
      {problem && <p className="field-error" id={`${id}-p`}>{i18n.code('lineup.problem', problem)}</p>}
    </div>
  );
}

/** Linhas do campo para o alto contraste, que dispensa a imagem do gramado. */
const PitchLines = () => (
  <svg className="pitch-lines" viewBox="0 0 68 105" preserveAspectRatio="none" aria-hidden="true"><g transform="matrix(0 1 1 0 0 0)">
    <path d="M1.500 1.500h102v65h-102zM52.500 1.500v65M1.500 13.800H18v40.400H1.500M1.500 24.800H7v18.400H1.500M103.500 13.800H87v40.400h16.500M103.500 24.800H98v18.400h5.500M18 26.700a9.150 9.150 0 0 1 0 14.600M87 26.700a9.150 9.150 0 0 0 0 14.600" />
    <circle cx="52.500" cy="34" r="9.150" />
  </g></svg>
);

const missingIn = (d: Draft) => d.starters.filter((p) => p === null).length;
function Editor({ offer, teamId, deadline, saved, squad, men, callUps, day, reload }: { /** O dia a dia da equipe; vazio enquanto não chega. */ men: readonly Man[]; /** Sem nada salvo, o time que a comissão poria em campo hoje. */ offer: Suggested | null; callUps: readonly CallUp[]; /** Dia do próximo jogo, ou hoje. */ day: string; teamId: string; deadline: Deadline; saved: LineupData; squad: SquadPlayer[]; reload: () => Promise<void> }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const { id: userId, handle } = useMe().profile;
  const kept = `${userId} ${teamId}`;
  const start = (l: LineupData): Draft => (!l.version && offer?.starters.length ? suggest(draftOf(l), offer, squad) : draftOf(l));
  const [draft, set] = useState<Draft>(() => drafts.get(kept) ?? start(saved));
  // Uma escalação mais nova chegou: sem mudanças pendentes, a tela passa para ela; com mudanças, vira conflito.
  const [seen, setSeen] = useState(saved.version);
  if (seen !== saved.version) { setSeen(saved.version); if (!drafts.has(kept)) set(start(saved)); }
  const [problems, setProblems] = useState<Map<string, string>>(new Map());
  const { busy, error, run, clear } = useAction();
  // Enquanto salva, nada muda na tela: a resposta substitui o rascunho inteiro.
  const locked = !saved.canEdit || busy;
  const dirty = JSON.stringify({ ...draft, version: 0 }) !== JSON.stringify({ ...start(saved), version: 0 });
  // O time da comissão está na tela e ainda não vale: dá para salvar sem mexer em nada, e sair não perde trabalho.
  const offered = !saved.version && !dirty && missingIn(draft) === 0;
  useEffect(() => {
    if (dirty) drafts.set(kept, draft); else drafts.delete(kept);
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [kept, draft, dirty]);

  const change = (next: Draft) => { set(next); setProblems(new Map()); clear(); };
  const reset = (to: LineupData) => { change(start(to)); drafts.delete(kept); };
  const now = useNow();
  const missing = missingIn(draft);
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

  // Vale na hora, sem passar pelo "Salvar escalação". Quem saiu do elenco não vai de volta.
  const help = (auto: boolean, keep: string[]) => run(async (call) => { await call('putMatchHelper', { params: { teamId }, body: { auto, keep: keep.filter((k) => squad.some((p) => p.id === k)) } }); await reload(); });

  const ask = () => void run(async (call) => {
    const s = await call('getSuggestedLineup', { params: { teamId } });
    if (s.starters.length) change(suggest(draft, s, squad)); else say(t('lineup.noSuggestion'));
  });

  const away = new Set(callUps.filter((c) => c.from <= day && day <= c.to).map((c) => c.playerId));
  const advised = useQuery('getSuggestedLineup', { params: { teamId } }).data, toChange = missing ? 0 : (advised?.starters.filter((s) => !draft.starters.includes(s.playerId)).length ?? 0);
  const spots = spotsOf(draft.orders.formation), watch = men.filter((p) => draft.starters.includes(p.playerId) && matchAlerts(p).length > 0);
  const eleven = squad.filter((p) => draft.starters.includes(p.id)), mean = (f: (p: SquadPlayer) => number) => Math.round(eleven.reduce((n, p) => n + f(p), 0) / eleven.length * 10) / 10, fresh = meanCondition(eleven);
  const bands = eleven.filter((p) => p.morale !== null).map((p) => moraleBand(p.morale!)), usual = bands.find((b) => bands.filter((x) => x === b).length > 5);
  const atRisk = (id: string | null) => { const m = men.find((p) => p.playerId === id); return m && risky(m) ? m.risk : undefined; };
  const select = (group: 'starters' | 'bench', i: number, label: string, slot: string | null) => (
    <PlayerSelect key={`${group}${i}`} at={slot ? spots[i] : undefined} label={label} slot={slot} value={draft[group][i] ?? null} risk={atRisk(draft[group][i] ?? null)} usual={usual} squad={squad} away={away} disabled={locked} problem={why(group, i)} onPick={(p) => change(place(draft, group, i, p))} />
  );
  const slots = slotsOf(draft.orders.formation);
  // Duas vagas iguais precisam de nomes diferentes: "Zagueiro 1" e "Zagueiro 2".
  const slotLabel = (slot: string, i: number) => { const same = slots.flatMap((s, k) => (s === slot ? [k] : [])); return i18n.code('position', slot) + (same.length > 1 ? ` ${same.indexOf(i) + 1}` : ''); };

  return (
    <div className="stack">
      {!saved.canEdit && <Notice kind="info"><p>{t('lineup.readOnly')}</p></Notice>}
      {deadline?.closeAt && <p>{Date.parse(deadline.closeAt) > now ? t('lineup.deadline', { day: i18n.day(deadline.day), at: i18n.at(deadline.closeAt, now), left: i18n.left(deadline.closeAt, now) }) : t('lineup.closing', { day: i18n.day(deadline.day) })}</p>}
      {conflict && <Notice kind="error"><p>{t('lineup.conflict')}</p><Button onClick={() => { reset(saved); void reload(); }}>{t('lineup.loadCurrent')}</Button></Notice>}
      <CalledUp list={callUps.filter((c) => squad.some((p) => p.id === c.playerId))} />
        {!dirty && !conflict && <Unfit saved={saved} squad={squad} onDone={reload} />}
      <Panel title={t('lineup.starters')} aside={<p className="hint">{!saved.updatedAt ? t('lineup.unsaved') : saved.updatedBy === handle ? t('lineup.updatedByYou') : t('lineup.updated', { who: saved.updatedBy ?? '–' })}</p>}>
        {saved.canEdit && toChange > 0 && <div className="actions"><Button onClick={() => document.getElementById('advice')?.scrollIntoView()}>{t('advice.jump', { n: toChange })}</Button></div>}
        <div className="tactics">
          <Select label={t('lineup.formation')} disabled={locked} value={draft.orders.formation ?? ''} options={[['', t('lineup.default')], ...(Object.keys(FORMATIONS) as Formation[]).map((f) => [f, f] as const)]}
            onChange={(f) => change(reshape(draft, squad, f || null))} />
        </div>
        <div className="field-map"><PitchLines />{slots.map((s, i) => select('starters', i, slotLabel(s, i), s))}</div>
        {usual && usual !== 'normal' && <p className="hint">{t('lineup.mood', { mood: t(`morale.${usual}`).toLocaleLowerCase(i18n.locale) })}</p>}
        {!saved.version && <Notice kind="info"><p>{t(offered ? 'lineup.offered' : 'lineup.none')}</p></Notice>}
        {eleven.length > 0 && <dl className="eleven-means">{eleven.some((p) => p.attributes) && <div><dt>{t('lineup.mean.level')}</dt><dd>{Math.round(mean((p) => levelOf(p) ?? 0))}</dd></div>}{fresh !== null && <div><dt>{t('lineup.mean.condition')}</dt><dd>{i18n.percent(fresh)}</dd></div>}<div><dt>{t('lineup.mean.age')}</dt><dd>{i18n.compact(mean((p) => p.age))}</dd></div><div><dt>{t('lineup.mean.height')}</dt><dd>{t('player.cm', { n: Math.round(mean((p) => p.heightCm)) })}</dd></div></dl>}
        {saved.canEdit && <div className="actions fill"><Button kind={missing === slots.length ? 'primary' : 'plain'} busy={busy} onClick={ask}>{t('lineup.suggest')}</Button>{missing > 0 && <Button busy={busy} onClick={() => change(fillByPosition(draft, squad.filter((p) => !away.has(p.id))))}>{t('lineup.fill')}</Button>}{missing < slots.length && <Button disabled={busy} onClick={() => change({ ...draft, starters: draft.starters.map(() => null), bench: draft.bench.map(() => null) })}>{t('lineup.clear')}</Button>}<p className="hint">{t('lineup.suggestHint')}{missing > 0 && ` ${t('lineup.fillHint')}`}</p></div>}
        {watch.length > 0 && <section className="eleven-watch"><h3>{t('daily.checkEleven')}</h3><ul>{watch.map((p) => <li key={p.playerId}><strong>{p.name}</strong><Alerts p={p} but={['sad', 'bench', 'contract']} /></li>)}</ul></section>}
        <p className="hint">{t('lineup.formationHint')}</p>
      </Panel>
      {saved.canEdit && squad.some((p) => p.attributes) && <Advice offer={advised} draft={draft} slots={slots} squad={squad} away={away} disabled={locked} onChange={change} />}
      <Panel title={t('lineup.bench')}><div className="bench">{draft.bench.map((_, i) => select('bench', i, t('lineup.reserve', { n: i + 1 }), null))}</div></Panel>
      {saved.canEdit && (
        <Panel title={t('lineup.helper')}>
          <Check label={t('lineup.helper.auto')} hint={t('lineup.helper.hint')} checked={saved.autoSubs} onChange={(on) => void help(on, saved.keep)} />
          {saved.autoSubs && <fieldset className="order" disabled={busy}>
            <legend>{t('lineup.helper.keep')}</legend>
            {draft.starters.slice(1).flatMap((id) => { const p = squad.find((x) => x.id === id); return p ? [<Check key={p.id} label={p.name} checked={saved.keep.includes(p.id)}
              onChange={(on) => void help(true, on ? [...saved.keep, p.id] : saved.keep.filter((k) => k !== p.id))} />] : []; })}
          </fieldset>}
        </Panel>
      )}
      <Panel title={t('lineup.orders')}>
        <p className="hint">{t('lineup.ordersHint')}</p>
        {ORDERS.map((o) => { const v = draft.orders[o], put = (n: number | null) => change({ ...draft, orders: { ...draft.orders, [o]: n } }); return (
          <fieldset key={o} className="order" disabled={locked}>
            <legend className="sr">{t(`lineup.${o}`)}</legend>
            <Check label={t('lineup.set', { order: t(`lineup.${o}`) })} hint={t(`lineup.${o}Hint`)} checked={v !== null} onChange={(on) => put(on ? 50 : null)} />
            {v !== null && <Range label={t(`lineup.${o}`)} value={v} onChange={put} />}
          </fieldset>
        ); })}
      </Panel>
      {saved.canEdit && (
        <div className="save-bar" data-dirty={(dirty || offered) && missing === 0 && !conflict}>
          {!conflict && <Failure error={error} />}
          {missing > 0 && <p id="lineup-missing">{t('lineup.missing', { n: missing })} {missing < slots.length && t('lineup.missingAt', { list: slots.flatMap((s, i) => (draft.starters[i] ? [] : [slotLabel(s, i)])).join(', ') })}</p>}
          <div className="actions">
            <Button kind="primary" busy={busy} disabled={(!dirty && !offered) || missing > 0 || conflict} aria-describedby={missing ? 'lineup-missing' : undefined} onClick={() => void save()}>{t('lineup.save')}</Button>
            {dirty && <Button busy={busy} onClick={() => reset(saved)}>{t('lineup.discard')}</Button>}
          </div>
        </div>
      )}
    </div>
  );
}

export function LineupSection({ clubId, teamId, deadline }: { clubId: string; teamId: string; deadline: Deadline }) {
  // Sem releitura automática: a tela não muda debaixo de quem edita. Um conflito aparece ao salvar.
  const lineup = useQuery('getLineup', { params: { teamId } }), squad = useQuery('getSquad', { params: { teamId } }), callUps = useCallUps(clubId), life = useQuery('getSquadLife', { params: { teamId } });
  return <Loaded query={lineup}>{(saved) => <Loaded query={squad}>{({ players, currentDay }) => {
    const editor = (offer: Suggested | null) => <Editor offer={offer} callUps={callUps} day={deadline?.day ?? currentDay} teamId={teamId} deadline={deadline} saved={saved} squad={players} men={life.data?.players ?? []} reload={lineup.reload} />;
    return saved.canEdit ? <Offered teamId={teamId} skip={saved.version > 0}>{editor}</Offered> : editor(null);
  }}</Loaded>}</Loaded>;
}
/** O time da comissão só é pedido quando a tela abre sem nada salvo; salvar depois não refaz a tela. */
function Offered({ teamId, skip, children }: { teamId: string; skip: boolean; children: (s: Suggested | null) => ReactNode }) {
  const [ask] = useState(!skip);
  return ask ? <Asked teamId={teamId}>{children}</Asked> : children(null);
}
/** Sem sugestão (elenco curto ou falha), a tela abre com o campo vazio, e o botão continua lá. */
function Asked({ teamId, children }: { teamId: string; children: (s: Suggested | null) => ReactNode }) {
  const { i18n: { t } } = useUi(), q = useQuery('getSuggestedLineup', { params: { teamId } });
  return q.data || q.error ? children(q.data ?? null) : <p className="loading" role="status">{t('app.loading')}</p>;
}
