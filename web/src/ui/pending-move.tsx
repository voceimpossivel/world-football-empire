import { useUi } from '../app/context.tsx';

type Pending = { category: string; startsOn: string };
const KEY = (playerId: string) => `wfe.pendingMove.${playerId}`;

/** Guarda a mudança de equipe marcada nesta máquina, até a data em que ela passa a valer. */
export function rememberMove(playerId: string, category: string, startsOn: string): void {
  try { localStorage.setItem(KEY(playerId), JSON.stringify({ category, startsOn })); } catch { /* sem armazenamento: some na próxima leitura */ }
}

/** Some quando a data da mudança chega (hoje >= data), não quando a equipe muda: o servidor já grava a equipe nova antes. */
function readMove(playerId: string, today: string): Pending | null {
  try {
    const raw = localStorage.getItem(KEY(playerId));
    if (!raw) return null;
    const v = JSON.parse(raw) as Pending;
    if (v.startsOn <= today) { localStorage.removeItem(KEY(playerId)); return null; }
    return v;
  } catch { return null; }
}

/** Há mudança marcada ainda não valendo: o botão de subir some. */
export function hasPendingMove(playerId: string, today: string): boolean {
  return readMove(playerId, today) !== null;
}

/** "Sobe ao principal em 2 de fev.": aparece até a mudança valer, com a data. */
export function PendingMove({ playerId, today }: { playerId: string; today: string }) {
  const { i18n } = useUi();
  const v = readMove(playerId, today);
  if (!v) return null;
  return <p className="hint pending-move">{i18n.t('move.pending', { team: i18n.code('academy.step', v.category), day: i18n.day(v.startsOn) })}</p>;
}
