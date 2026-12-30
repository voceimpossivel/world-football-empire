import { createContext, useContext, useId, type ReactNode } from 'react';
import { useUi } from '../app/context.tsx';
import { contrast, crestOf, identityOf, lineOf, type ClubLook, type Identity } from '../app/identity.ts';
import { kitsFor } from '../match3d/kit.ts';

const OUTLINE: Record<Identity['shape'], string> = {
  shield: 'M6 6H58V34C58 50 46 58 32 63 18 58 6 50 6 34Z', round: 'M32 3A29 29 0 1 1 31.990 3Z', pointed: 'M32 2 58 11V36C58 48 47 56 32 63 17 56 6 48 6 36V11Z',
  square: 'M12 5H52Q58 5 58 11V44Q58 50 52 52L32 62 12 52Q6 50 6 44V11Q6 5 12 5Z', swiss: 'M6 8Q19 12 32 4 45 12 58 8 55 24 58 36 56 52 32 63 8 52 6 36 9 24 6 8Z',
};
function Pattern({ kind }: { kind: Identity['pattern'] }) {
  switch (kind) {
    case 'stripes': return <path d="M12 0h8v64h-8zM28 0h8v64h-8zM44 0h8v64h-8z" />;
    case 'hoops': return <path d="M0 8h64v8H0zM0 24h64v8H0zM0 40h64v8H0zM0 56h64v8H0z" />;
    case 'halves': return <path d="M32 0h32v64H32z" />;
    case 'sash': return <path d="M0 0h16l48 48v16H48L0 16z" />;
    case 'band': return <path d="M0 22h64v18H0z" />;
    case 'cross': return <path d="M26 0h12v24h26v12H38v28H26V36H0V24h26z" />;
    case 'chevron': return <path d="M0 14 32 38 64 14v16L32 54 0 30z" />;
    default: return null;
  }
}

/** As cores do clube, para uma peça pintar o fundo ou a borda. */
export const colours = (club: ClubLook): object => { const { main, second } = identityOf(club); return { '--main': main, '--second': second }; };
/** Preto some no fundo escuro: aí vale a outra cor do clube. */
const glow = (club: ClubLook): string => { const { main, second } = identityOf(club); return contrast(main, '#060d18') < 1.6 ? second : main; };
/** As cores dos dois lados de um jogo: mandante e visitante. */
export const duel = (home: ClubLook, away: ClubLook): object => ({ '--a': glow(home), '--b': glow(away) });

/** Sempre decorativo: o nome do clube está escrito ao lado. */
export function Crest({ club, size = 'm' }: { club: ClubLook; size?: 's' | 'm' | 'l' | 'xl' }) {
  const id = useId(), { main, second, ink, pattern, shape, initials } = identityOf(club), official = crestOf(club.name);
  // O escudo das federações não está no jogo, e não se inventa um: vale o código do país.
  if (club.clubId === null) return <span className="country-code" aria-hidden="true">{club.shortName}</span>;
  if (official) return <img className={`crest ${size}`} src={official} alt="" />;
  return (
    <svg className={`crest ${size}`} viewBox="0 0 64 66" aria-hidden="true">
      <clipPath id={id}><path d={OUTLINE[shape]} /></clipPath>
      <g clipPath={`url(#${id})`}><path fill={main} d="M0 0h64v66H0z" /><g fill={second}><Pattern kind={pattern} /></g></g>
      <path d={OUTLINE[shape]} fill="none" stroke={second} strokeWidth="5" /><path d={OUTLINE[shape]} fill="none" className="crest-edge" strokeWidth="2" />
      <rect x="11" y="23" width="42" height="18" rx="3" fill={main} stroke={second} strokeWidth="2" />
      <text x="32" y="37.500" textAnchor="middle" fontSize={initials.length > 2 ? 14 : 16} fontWeight="800" fill={ink}>{initials}</text>
    </svg>
  );
}

/** Camisa do clube, enquanto a de 3D não chega; a do goleiro tem a mesma cor que ela terá. Sem número: o jogo ainda não tem numeração. */
export function Shirt({ club, keeper }: { club: ClubLook; keeper?: boolean }) {
  const id = useId(), { main, second, pattern } = identityOf(club);
  const [body, trim] = keeper ? (({ homeKeeper: k }) => [k.shirt, k.trim])(kitsFor(club, { name: '' })) : [main, second];
  const cut = 'M20 4 8 9 1 24 12 30 15 26V60H49V26L52 30 63 24 56 9 44 4C41 10 23 10 20 4Z';
  return (
    <svg className="shirt" viewBox="0 0 64 64" aria-hidden="true">
      <clipPath id={id}><path d={cut} /></clipPath>
      <g clipPath={`url(#${id})`}><path fill={body} d="M0 0h64v64H0z" />{!keeper && <g fill={trim}><Pattern kind={pattern} /></g>}<path fill={trim} d="M0 21 14 28 12 32-2 26zM64 21 50 28l2 4 14-6zM18 2h28v3C41 13 23 13 18 5z" /><path className="shirt-fold" d="M15 26c5 8 5 22 1 34h-4V26zM49 26c-5 8-5 22-1 34h4V26z" /></g>
      <path d={cut} fill="none" className="crest-edge" strokeWidth="1.500" />
    </svg>
  );
}

/** Clube da tela, para camisas e detalhes saírem na cor dele. */
const Colours = createContext<ClubLook>({ name: '' });
export const useClubLook = (): ClubLook => useContext(Colours);
export function ClubColours({ club, children }: { club: ClubLook; children: ReactNode }) {
  return <Colours value={club}>{children}</Colours>;
}

/** Cor por setor do campo; a sigla está sempre escrita. */
export function Position({ code, full }: { code: string; full?: boolean }) {
  const { i18n } = useUi();
  return <span className="pos" data-line={lineOf(code)} title={full ? undefined : i18n.code('position', code)}>{i18n.code(full ? 'position' : 'position.short', code)}</span>;
}

/** Nome do clube com o escudo, para dentro de um link ou célula. */
export const ClubName = ({ club, size = 's' }: { club: ClubLook; size?: 's' | 'm' }) => <span className="club-name"><Crest club={club} size={size} /><span>{club.name}</span></span>;

/** Cabeçalho das telas de um clube, com as faixas nas cores dele. */
export function Hero({ club, small, art, children }: { club: ClubLook; small?: boolean; art?: ReactNode; children: ReactNode }) {
  const { main, second } = identityOf(club);
  return <div className={`hero ${small ? 'small' : ''}`} style={{ '--main': main, '--second': second } as object}><span className="hero-stripes" aria-hidden="true" />{art ?? <Crest club={club} size={small ? 'l' : 'xl'} />}<div>{children}</div></div>;
}
