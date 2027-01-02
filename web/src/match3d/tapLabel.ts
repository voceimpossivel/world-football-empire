/** Texto do rótulo ao tocar num atleta: o nome e só o que não é zero (gols, amarelos, vermelhos). */
export function tapLabel(name: string, goals: number, yellow: number, red: number): string {
  const parts = [name];
  if (goals > 0) parts.push(`⚽ ${goals}`);
  if (yellow > 0) parts.push(`🟨 ${yellow}`);
  if (red > 0) parts.push(`🟥 ${red}`);
  return parts.join(' · ');
}
