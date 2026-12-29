/** O sol segue a hora em que a partida começou, no fuso de quem assiste, que é a hora escrita na tela. */
export const darkAt = (kickoffAt: string | null): boolean => { if (!kickoffAt) return false; const h = new Date(kickoffAt).getHours(); return h >= 18 || h < 6; };
