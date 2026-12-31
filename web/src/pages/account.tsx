import { useState, type FormEvent } from 'react';
import { ApiError } from '../api/client.ts';
import { useAction, useQuery } from '../app/data.ts';
import { useSession, useUi } from '../app/context.tsx';
import { useMe } from '../app/me.tsx';
import { Button, Dialog, Failure, Field, Loaded, PageTitle, Panel, TableWrap, useErrorText } from '../ui/kit.tsx';

const HANDLE = /^(?!.*  )[\p{L}\p{N}_-][\p{L}\p{N}_ -]{1,22}[\p{L}\p{N}_-]$/u;
const RESERVED = /^(apagado|treinador)-/i;
export const validHandle = (h: string): boolean => HANDLE.test(h) && !RESERVED.test(h);

function ProfilePanel() {
  const { i18n: { t, date }, say } = useUi();
  const { profile, reload } = useMe();
  const [handle, setHandle] = useState(profile.handle);
  const [invalid, setInvalid] = useState(false);
  const { busy, error, run, clear } = useAction();
  const errorText = useErrorText();
  const taken = error instanceof ApiError && error.code === 'handle_taken';
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const typed = handle.trim();
    if (typed === profile.handle) return;
    if (!validHandle(typed)) { setInvalid(true); return; }
    void run((call) => call('updateMe', { body: { handle: typed } })).then((ok) => { if (ok) { say(t('app.saved')); void reload(); } });
  };
  return (
    <Panel title={t('account.profile')}>
      {!taken && <Failure error={error} />}
      <form className="row-form" onSubmit={submit} noValidate>
        <Field label={t('account.handle')} name="handle" autoComplete="off" hint={t('account.handleHint')} value={handle}
          error={invalid ? t('account.handleInvalid') : taken ? errorText(error) : undefined} onChange={(e) => { setHandle(e.target.value); setInvalid(false); clear(); }} />
        <Button type="submit" kind="primary" busy={busy}>{t('app.save')}</Button>
      </form>
      <p className="hint">{t('account.since', { date: date(profile.createdAt) })}</p>
    </Panel>
  );
}

function SessionsPanel() {
  const { i18n: { t, ago, dateTime }, say } = useUi();
  const { signOut } = useSession();
  const list = useQuery('listSessions', {});
  const { busy, error, run } = useAction();
  const end = (id: string, device: string) => void run((call) => call('deleteSession', { params: { sessionId: id } })).then((ok) => { if (ok) say(t('account.ended', { device })); void list.reload(); });
  return (
    <Panel title={t('account.sessions')}>
      <Failure error={error} />
      <Loaded query={list}>{({ currentId, sessions }) => (
        <TableWrap><table className="stacked" role="table">
          <thead role="rowgroup"><tr role="row"><th scope="col">{t('account.device')}</th><th scope="col">{t('account.signedInAt')}</th><th scope="col">{t('account.lastSeen')}</th><th scope="col"><span className="sr">{t('account.actions')}</span></th></tr></thead>
          <tbody role="rowgroup">{sessions.map((s) => (
            <tr key={s.id} role="row">
              <th scope="row" role="rowheader">{s.device}{s.id === currentId && <span className="hint"> ({t('account.current')})</span>}</th>
              <td role="cell" data-label={t('account.signedInAt')}>{dateTime(s.createdAt)}</td>
              <td role="cell" data-label={t('account.lastSeen')}><time dateTime={s.lastSeenAt} title={dateTime(s.lastSeenAt)}>{ago(s.lastSeenAt)}</time></td>
              <td className="end acts" role="cell">{s.id === currentId
                ? <Button onClick={() => void signOut()}>{t('nav.signOut')}</Button>
                : <Button busy={busy} aria-label={t('account.endOf', { device: s.device })} onClick={() => end(s.id, s.device)}>{t('account.end')}</Button>}</td>
            </tr>
          ))}</tbody>
        </table></TableWrap>
      )}</Loaded>
    </Panel>
  );
}

function DataPanel() {
  const { i18n: { t }, say } = useUi();
  const { forget } = useSession();
  const { profile } = useMe();
  const exporting = useAction(), deleting = useAction();
  const [asking, setAsking] = useState(false);
  const [typed, setTyped] = useState('');
  const download = () => void exporting.run(async (call) => {
    const data = await call('exportMe', {});
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `world-football-empire-${profile.id}.json` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    say(t('account.exported'));
  });
  const remove = (e: FormEvent) => {
    e.preventDefault();
    if (typed === profile.handle) void deleting.run((call) => call('deleteMe', {})).then((ok) => { if (ok) forget('accountDeleted'); });
  };
  return (
    <Panel title={t('account.data')}>
      <Failure error={exporting.error} />
      <p>{t('account.dataHint')}</p>
      <div className="actions">
        <Button busy={exporting.busy} onClick={download}>{t('account.export')}</Button>
        <Button kind="danger" onClick={() => { setTyped(''); deleting.clear(); setAsking(true); }}>{t('account.delete')}</Button>
      </div>
      {asking && (
        <Dialog title={t('account.delete')} onClose={() => setAsking(false)}>
          <p>{t('account.deleteHint')}</p>
          <p>{t('account.deleteLogin')}</p>
          <Failure error={deleting.error} />
          <form onSubmit={remove}>
            <Field label={t('account.deleteConfirm', { handle: profile.handle })} autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
            <div className="actions">
              <Button onClick={() => setAsking(false)}>{t('app.cancel')}</Button>
              <Button type="submit" kind="danger" busy={deleting.busy} disabled={typed !== profile.handle}>{t('account.deleteSubmit')}</Button>
            </div>
          </form>
        </Dialog>
      )}
    </Panel>
  );
}

export function AccountPage() {
  const { i18n: { t } } = useUi();
  return <><PageTitle>{t('account.title')}</PageTitle><ProfilePanel /><SessionsPanel /><DataPanel /></>;
}
