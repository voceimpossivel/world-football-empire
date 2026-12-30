import { useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { useUi } from '../app/context.tsx';
import { useAction, useQuery } from '../app/data.ts';
import { addDays } from '../app/game.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { Past } from './competitions.tsx';
import { Jersey } from '../ui/athlete.tsx';
import { useClubLook } from '../ui/club.tsx';
import { Button, Confirm, Loaded, Panel, Select } from '../ui/kit.tsx';

type About = Routes['getClubAbout']['response'];
type Posts = Routes['getClubPosts']['response'];
type Post = Posts['posts'][number];
type Term = Post['terms'][number];

function Facts({ about: a }: { about: About }) {
  const { i18n } = useUi();
  const { t } = i18n, club = useClubLook();
  const founded = a.foundedOn ? i18n.day(a.foundedOn) : a.foundedYear, place = [a.city, a.region].filter(Boolean).join(', ');
  const facts = [
    [t('history.founded'), founded], [t('history.city'), place],
    [t('history.stadium'), a.stadium?.name], [t('history.capacity'), a.stadium && t('history.seats', { n: i18n.number(a.stadium.capacity) })],
  ].filter((f) => f[1]);
  return (
    <Panel title={t('history.about')}>
      <div className="about"><Jersey id={`club-${club.name}`} name="" club={club} keeper={false} />{facts.length > 0 && <dl className="facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}</div>
      {a.history ? (
        <>
          <p className="prose" lang="pt-BR">{a.history.text}</p>
          <p className="hint">{i18n.locale !== 'pt-BR' && `${t('history.language')} `}<a href={a.history.source} target="_blank" rel="noreferrer">{t('history.source')}</a></p>
        </>
      ) : <p className="hint">{t(a.idols.length ? 'history.noText' : 'history.nothing')}</p>}
    </Panel>
  );
}

function Idols({ idols }: { idols: About['idols'] }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const club = useClubLook();
  const years = (i: About['idols'][number]) => (!i.fromYear ? null : i.toYear === i.fromYear ? String(i.fromYear) : i.toYear ? t('history.years', { from: i.fromYear, to: i.toYear }) : t('history.since', { from: i.fromYear }));
  return (
    <Panel title={t('history.idols')}>
      {!idols.length ? <p className="hint">{t('history.noIdols')}</p> : (
        <ul className="idols">{idols.map((i) => (
          <li key={i.id}>
            <Jersey id={`idol-${i.id}`} name={i.name} club={club} keeper={i.line === 'GK'} />
            <div><strong>{i.name}</strong><p>{i18n.code('line', i.line)}</p>{years(i) && <p className="num">{years(i)}</p>}{i.deceased && <p className="hint">{t('history.deceased')}</p>}</div>
          </li>
        ))}</ul>
      )}
    </Panel>
  );
}

function PostRow({ clubId, today, post: p, data, reload }: { clubId: string; today: string; post: Post; data: Posts; reload: () => Promise<void> }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const [picked, pick] = useState('');
  const [doing, set] = useState<{ kind: 'call'; idolId: string; name: string } | { kind: 'end'; term: Term } | null>(null);
  const { busy, error, run, clear } = useAction();
  const name = i18n.code('post', p.post), last = p.terms.at(-1), open = p.terms.some((x) => x.endsOn === null);
  // O servidor marca o começo: amanhã, ou o dia seguinte à saída de quem está no cargo.
  const starts = addDays(last?.endsOn ?? today, 1);
  const free = data.candidates.filter((c) => !c.busy || (c.busyUntil !== null && c.busyUntil < starts));
  const chosen = free.find((c) => c.idolId === picked), wage = i18n.money(p.wageCentsMonth);
  const close = () => { set(null); clear(); };
  const send = async () => {
    let term: Term | null = null;
    const ok = await run(async (call) => {
      // Recusado ou não, a lista e o salário na tela passam a ser os atuais.
      try { term = (doing!.kind === 'call' ? await call('appointIdol', { params: { clubId }, body: { post: p.post, idolId: doing!.idolId, wageCentsMonth: p.wageCentsMonth } }) : await call('endPost', { params: { clubId, termId: doing!.term.id } })).term as Term; }
      finally { await reload(); }
    });
    if (!ok || !term) return;
    const { name: who, startsOn, endsOn } = term as Term;
    say(doing!.kind === 'call' ? t('posts.called', { who, day: i18n.day(startsOn) }) : t('posts.ended', { who, day: i18n.day(endsOn!) }));
    set(null); pick('');
  };
  return (
    <li>
      <h3>{name}</h3>
      <p>{t(`posts.${p.post}`, { n: i18n.percent(p.effect - 1) })}</p>
      {!p.terms.length && <p className="hint">{t('posts.vacant')} {t('posts.wage', { value: wage })}</p>}
      {p.terms.map((x) => (
        <div key={x.id} className="term">
          <p><strong>{x.name}</strong>. {x.startsOn > today && `${t('posts.from', { day: i18n.day(x.startsOn) })} `}{x.endsOn && `${t('posts.until', { day: i18n.day(x.endsOn) })} `}{t('posts.wage', { value: i18n.money(x.wageCentsMonth) })}</p>
          {data.canManage && !x.endsOn && <Button aria-label={t('posts.endOne', { who: x.name })} onClick={() => { clear(); set({ kind: 'end', term: x }); }}>{t('posts.end')}</Button>}
        </div>
      ))}
      {data.canManage && !open && (free.length ? (
        <form className="filters" onSubmit={(e) => { e.preventDefault(); if (chosen) { clear(); set({ kind: 'call', idolId: chosen.idolId, name: chosen.name }); } }}>
          <Select hideLabel label={t('posts.who', { post: name })} value={chosen?.idolId ?? ''} options={[['', t('posts.choose')], ...free.map((c) => [c.idolId, `${c.name} (${i18n.code('line', c.line)})`] as const)]} onChange={pick} />
          <Button type="submit" kind="primary" disabled={!chosen}>{t('posts.call')}</Button>
        </form>
      ) : <p className="hint">{t('posts.nobody')}</p>)}
      {doing?.kind === 'call' && <Confirm title={t('posts.callTitle', { who: doing.name, post: name })} action={t('posts.call')} busy={busy} error={error} onConfirm={() => void send()} onClose={close}><p>{t('posts.callHint', { day: i18n.day(starts), value: wage })}</p><p className="hint">{t('posts.fiction')}</p></Confirm>}
      {doing?.kind === 'end' && <Confirm danger title={t('posts.endTitle', { who: doing.term.name })} action={t('posts.end')} busy={busy} error={error} onConfirm={() => void send()} onClose={close}><p>{t('posts.endHint')}</p></Confirm>}
    </li>
  );
}

/** Cargos para ídolos. É ficção do jogo, e a tela diz isso antes de tudo. */
function PostsPanel({ clubId, today }: { clubId: string; today: string }) {
  const { i18n: { t } } = useUi();
  const query = useQuery('getClubPosts', { params: { clubId } }, WORLD_REFRESH);
  return (
    <Panel title={t('posts.title')}>
      <p>{t('posts.fiction')}</p>
      <Loaded query={query}>{(data) => (
        <>
          {!data.canManage && <p className="hint">{t('posts.readOnly')}</p>}
          <ul className="posts">{data.posts.map((p) => <PostRow key={p.post} clubId={clubId} today={today} post={p} data={data} reload={query.reload} />)}</ul>
        </>
      )}</Loaded>
    </Panel>
  );
}

export function HistorySection({ clubId, today, staff }: { clubId: string; today: string; staff: boolean }) {
  const query = useQuery('getClubAbout', { params: { clubId } });
  return <>
    <Loaded query={query}>{(about) => <><Facts about={about} />{(about.idols.length > 0 || about.history) && <Idols idols={about.idols} />}</>}</Loaded>
    <Past clubId={clubId} />
    {staff && <PostsPanel clubId={clubId} today={today} />}
  </>;
}
