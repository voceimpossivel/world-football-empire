/** Desenho do lance, sempre ao lado do nome dele. Lance sem desenho próprio ganha um ponto. */
const DRAW: Record<string, () => React.ReactNode> = {
  goal: () => <><circle cx="12" cy="12" r="9" fill="#fff" stroke="#10151c" strokeWidth="1.5" /><path d="m12 7.6 4.2 3-1.6 5H9.400l-1.6-5z" fill="#10151c" /><path d="M12 3v4.600M20.5 9.300l-4.3 1.300M17.3 19.300l-2.7-3.700M6.7 19.300l2.7-3.700M3.5 9.300l4.3 1.3" stroke="#10151c" strokeWidth="1.5" /></>,
  yellow_card: () => <rect x="7" y="4" width="10.5" height="15.5" rx="1.5" fill="#ffd21f" stroke="#10151c" transform="rotate(8 12 12)" />,
  red_card: () => <rect x="7" y="4" width="10.5" height="15.5" rx="1.5" fill="#e5262f" stroke="#fff" transform="rotate(8 12 12)" />,
  substitution: () => <g fill="none" strokeWidth="2.75" strokeLinecap="round" strokeLinejoin="round"><path d="M8 19V5M4 9l4-4 4 4" stroke="#4fd58b" /><path d="M16 5v14M12 15l4 4 4-4" stroke="#ff7a70" /></g>,
  injury: () => <><circle cx="12" cy="12" r="9" fill="#fff" stroke="#10151c" /><path d="M12 7v10M7 12h10" stroke="#d3202a" strokeWidth="3.5" /></>,
  penalty: () => <><path d="M3 18V6h18v12" fill="none" stroke="currentColor" strokeWidth="2" /><circle cx="12" cy="16" r="3" fill="currentColor" /></>,
  var_decision: () => <><rect x="3" y="5" width="18" height="12" rx="1.5" fill="none" stroke="currentColor" strokeWidth="2" /><path d="M8 21h8" stroke="currentColor" strokeWidth="2" /></>,
};
export function LanceMark({ type }: { type: string }) {
  const draw = DRAW[type];
  return <svg className="lance" viewBox="0 0 24 24" aria-hidden="true">{draw ? draw() : <circle cx="12" cy="12" r="3" fill="currentColor" opacity=".6" />}</svg>;
}
