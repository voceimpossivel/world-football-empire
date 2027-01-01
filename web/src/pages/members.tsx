import { useState, type FormEvent } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { navigate, useUi } from '../app/context.tsx';
import { useAction, useQuery } from '../app/data.ts';
import { useShownName } from '../app/nickname.tsx';
import { useMe } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Button, Confirm, Failure, Field, Loaded, Panel, Select, TableWrap } from '../ui/kit.tsx';

type Members = Routes['getClubMembers']['response'];
type Role = Routes['inviteMember']['body']['role'];
type Person = Routes['searchPeople']['response']['people'][number];
const REFRESH = 20_000;
/** O mesmo formato que o servidor exige de um apelido. */
const HANDLE = '(?!.*  )[\\p{L}\\p{N}_\\-][\\p{L}\\p{N}_ \\-]{1,22}[\\p{L}\\p{N}_\\-]';

function Invite({ clubId, club, grantable, reload }: { clubId: string; club: string; grantable: Role[]; reload: () => Promise<void> }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const { profile } = useMe();
  const [text, setText] = useState('');
  const [found, setFound] = useState<Person[] | null>(null);
  const [picked, pick] = useState('');
  const [role, setRole] = useState<Role | ''>('');
  const [asking, ask] = useState(false);
  const { busy, error, run, clear } = useAction();
  const person = found?.find((p) => p.userId === picked) ?? (found?.length === 1 ? found[0] : undefined);
  const search = (e: FormEvent) => { e.preventDefault(); void run(async (call) => { setFound((await call('searchPeople', { params: { clubId }, query: { handle: text.trim() } })).people.filter((p) => p.userId !== profile.id)); pick(''); }); };
  const send = async () => {
    if (!person || !role) return;
    if (await run(async (call) => { await call('inviteMember', { params: { clubId }, body: { userId: person.userId, handle: person.handle, role } }); await reload(); })) {
      say(t('members.invited', { who: person.handle })); setFound(null); setText(''); setRole(''); ask(false);
    }
  };
  return (
    <>
      <h3>{t('members.invite')}</h3>
      <p className="hint">{t('members.inviteHint')}</p>
      <form className="filters" onSubmit={search}>
        <Field label={t('members.handle')} hint={t('members.handleHint')} value={text} required pattern={HANDLE} autoComplete="off" onChange={(e) => { setText(e.target.value); setFound(null); clear(); }} />
        <Button type="submit" busy={busy}>{t('members.search')}</Button>
      </form>
      <div role="status">{found?.length === 0 && <p>{t('members.nobody')}</p>}</div>
      {!!found?.length && (
        <form className="filters" onSubmit={(e) => { e.preventDefault(); if (role === 'owner') ask(true); else void send(); }}>
          <Select label={t('club.member')} value={person?.userId ?? ''} options={[...(found.length > 1 ? [['', t('members.chooseRole')] as const] : []), ...found.map((p) => [p.userId, p.handle] as const)]} onChange={pick} />
          <Select label={t('members.role')} value={role} options={[['', t('members.chooseRole')], ...grantable.map((r) => [r, i18n.code('role', r)] as const)]} onChange={setRole} />
          <Button type="submit" kind="primary" busy={busy} disabled={!role || !person}>{t('members.send')}</Button>
        </form>
      )}
      {!asking && <Failure error={error} />}
      {asking && person && <Confirm danger title={t('members.transferTitle', { club, who: person.handle })} action={t('members.transfer')} busy={busy} error={error} onConfirm={() => void send()} onClose={() => { ask(false); clear(); }}><p>{t('members.transferHint')}</p></Confirm>}
    </>
  );
}

/** Quem administra o clube, com cargos e presença; para quem gere cargos, também os convites. */
export function MembersPanel({ clubId, club }: { clubId: string; club: string }) {
  const shown = useShownName();
  const { i18n, say } = useUi();
  const { t } = i18n;
  const { profile, reloadClubs } = useMe();
  const query = useQuery('getClubMembers', { params: { clubId } }, REFRESH), presence = useQuery('getClubPresence', { params: { clubId } }, REFRESH);
  const [removing, setRemoving] = useState<{ userId: string; handle: string; role: string } | null>(null);
  const { busy, error, run, clear } = useAction();
  const me = removing?.userId === profile.id;
  const remove = async () => {
    const { userId, role } = removing!;
    // Quem tem outro cargo no clube continua nele.
    const gone = me && (query.data?.members.find((m) => m.userId === userId)?.roles.length ?? 1) < 2;
    if (!await run(async (call) => { await call('removeRole', { params: { clubId, userId, role: role as Role } }); if (me) await reloadClubs(); if (!gone) await query.reload(); })) return;
    setRemoving(null);
    say(t(me ? 'members.left' : 'members.removed'));
    if (gone) navigate(href.home());
  };
  const cancel = (inviteId: string) => run(async (call) => { await call('cancelInvite', { params: { clubId, inviteId } }); await query.reload(); }).then((ok) => { if (ok) say(t('members.cancelled')); });
  const row = (m: Members['members'][number], grantable: string[]) => {
    const status = presence.data?.members.find((p) => p.userId === m.userId)?.status, self = m.userId === profile.id;
    return (
      <tr key={m.userId} role="row">
        <th scope="row" role="rowheader">{shown(m.handle)}{self && <span className="hint"> ({t('club.you')})</span>}</th>
        <td role="cell" data-label={t('members.role')}><ul className="roles">{m.roles.map(({ role }) => {
          const name = i18n.code('role', role);
          return <li key={role}>{name}{role !== 'owner' && (self || grantable.includes(role)) && <Button kind="quiet" aria-label={t(self ? 'members.leaveOne' : 'members.removeOne', { role: name, who: m.handle })} onClick={() => setRemoving({ userId: m.userId, handle: m.handle, role })}>{t(self ? 'members.leave' : 'members.remove')}</Button>}</li>;
        })}</ul></td>
        <td role="cell" data-label={t('club.status')}>{status ? <span className={`presence ${status}`}><i aria-hidden="true" />{t(`presence.${status}`)}</span> : '–'}</td>
      </tr>
    );
  };
  return (
    <Panel title={t('club.staff')}>
      <Loaded query={query}>{({ members, grantable, invites }) => (
        <>
          <TableWrap><table className="stacked" role="table">
            <thead role="rowgroup"><tr role="row"><th scope="col">{t('club.member')}</th><th scope="col">{t('members.role')}</th><th scope="col">{t('club.status')}</th></tr></thead>
            <tbody role="rowgroup">{members.map((m) => row(m, grantable))}</tbody>
          </table></TableWrap>
          {invites && invites.length > 0 && (
            <>
              <h3>{t('members.pending')}</h3>
              <TableWrap><table className="stacked" role="table">
                <thead role="rowgroup"><tr role="row"><th scope="col">{t('club.member')}</th><th scope="col">{t('members.role')}</th><th scope="col">{t('members.invitedBy')}</th><th scope="col">{t('members.expires')}</th><th scope="col">{t('members.action')}</th></tr></thead>
                <tbody role="rowgroup">{invites.map((x) => <tr key={x.id} role="row"><th scope="row" role="rowheader">{shown(x.handle)}</th><td role="cell" data-label={t('members.role')}>{i18n.code('role', x.role)}</td><td role="cell" data-label={t('members.invitedBy')}>{x.invitedBy ?? '–'}</td><td role="cell" data-label={t('members.expires')}>{i18n.dateTime(x.expiresAt)}</td><td role="cell" className="acts">{grantable.includes(x.role) ? <Button kind="quiet" busy={busy} aria-label={t('members.cancelOne', { who: x.handle })} onClick={() => void cancel(x.id)}>{t('members.cancel')}</Button> : '–'}</td></tr>)}</tbody>
              </table></TableWrap>
            </>
          )}
          {!removing && <Failure error={error} />}
          {grantable.length > 0 && <Invite clubId={clubId} club={club} grantable={grantable as Role[]} reload={query.reload} />}
        </>
      )}</Loaded>
      {removing && <Confirm danger title={t(me ? 'members.leaveTitle' : 'members.removeTitle', { role: i18n.code('role', removing.role), who: shown(removing.handle) })} action={t(me ? 'members.leave' : 'members.remove')} busy={busy} error={error} onConfirm={() => void remove()} onClose={() => { setRemoving(null); clear(); }}><p>{t(me ? 'members.leaveHint' : 'members.removeHint')}</p></Confirm>}
    </Panel>
  );
}

/** Convites recebidos. Sem nenhum, não ocupa espaço. */
export function MyInvites() {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const { reloadClubs } = useMe();
  const query = useQuery('getMyInvites', {}, REFRESH);
  const { busy, error, run } = useAction();
  const answer = async (id: string, club: string, yes: boolean) => {
    const ok = await run(async (call) => {
      try { await call(yes ? 'acceptInvite' : 'declineInvite', { params: { inviteId: id } }); }
      finally { await Promise.all([query.reload(), reloadClubs()]); }
    });
    if (ok) say(t(yes ? 'invites.accepted' : 'invites.declined', { club }));
  };
  if (!query.data?.invites.length) return <Failure error={error ?? (query.data ? null : query.error)} />;
  return (
    <Panel title={t('invites.title')}>
      <p className="hint">{t('invites.hint')}</p>
      <ul className="offers">{query.data.invites.map((x) => (
        <li key={x.id}>
          <p><strong>{x.club.name}</strong>: {i18n.code('role', x.role)}</p>
          <p className="hint">{x.invitedBy && `${t('invites.by', { who: x.invitedBy })} `}{t('invites.until', { when: i18n.dateTime(x.expiresAt) })}</p>
          {x.role === 'owner' && <p>{t('invites.owner')}</p>}
          <div className="actions"><Button kind="primary" busy={busy} aria-label={t('invites.acceptOne', { club: x.club.name })} onClick={() => void answer(x.id, x.club.name, true)}>{t('invites.accept')}</Button><Button busy={busy} aria-label={t('invites.declineOne', { club: x.club.name })} onClick={() => void answer(x.id, x.club.name, false)}>{t('invites.decline')}</Button></div>
        </li>
      ))}</ul>
      <Failure error={error} />
    </Panel>
  );
}
