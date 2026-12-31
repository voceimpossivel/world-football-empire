import { createContext, useContext, useId, type ReactNode } from 'react';
import { useUi } from '../app/context.tsx';
import { contrast, crestOf, identityOf, lineOf, type ClubLook, type Identity } from '../app/identity.ts';
import { kitOf } from '../match3d/kit.ts';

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
      <text x="32" y="37.5" textAnchor="middle" fontSize={initials.length > 2 ? 14 : 16} fontWeight="800" fill={ink}>{initials}</text>
    </svg>
  );
}

const CUT = 'M26 2.5C22 4 18 5 16 6.5 12 9 10.5 18 9 29 12 31.5 15 31.5 17.8 30.5L19 28C20 38 17 50 16 59.5 26 62.5 41 62.5 51 59.5 50 50 47 38 48 28L49.2 30.5C52 31.5 55 31.5 58 29 56.5 18 55 9 51 6.5 49 5 45 4 41 2.5 37 4.5 30 4.5 26 2.5Z';
/** O desenho visto de costas, com as medidas da camisa em 3D (match3d/players.ts). */
function Back({ kind }: { kind: Identity['pattern'] }) {
  switch (kind) {
    case 'stripes': return <path d="M14 0h4.5v64H14zM22.5 0H27v64h-4.5zM31 0h4.5v64H31zM39.5 0H44v64h-4.5zM48 0h4.5v64H48z" />;
    case 'hoops': return <path d="M0 8.5h64v5.5H0zM0 20h64v5.5H0zM0 31.5h64V37H0zM0 43h64v5.5H0zM0 54.5h64V60H0z" />;
    case 'halves': return <path d="M33.5 0H64v64H33.5z" />;
    case 'sash': return <path d="M12 7.5 52 52.5V60L12 15z" />;
    case 'band': return <path d="M17 25h33v11H17z" />;
    case 'cross': return <path d="M30.5 0h6v64h-6zM17 20h33v6H17z" />;
    case 'chevron': return <path d="M17 14 33.5 29 50 14v9L33.5 38 17 23z" />;
    default: return null;
  }
}

/** Camisa do clube de costas, enquanto a de 3D não chega: mesmo corte, mesmo desenho e a mesma cor de goleiro, para a troca não chamar atenção. Sem número: o jogo ainda não tem numeração. */
export function Shirt({ club, keeper }: { club: ClubLook; keeper?: boolean }) {
  const id = useId(), { pattern } = identityOf(club).wear, kits = kitOf(club), { shirt, trim } = keeper ? kits.keeper : kits.home, drawn = !keeper && pattern !== 'plain';
  return (
    <svg className="shirt" viewBox="0 0 64 64" aria-hidden="true">
      <clipPath id={id}><path d={CUT} /></clipPath>
      <g clipPath={`url(#${id})`}>
        <path fill={shirt} d="M0 0h64v64H0z" />
        {drawn && <><g fill={trim}><Back kind={pattern} /></g>{pattern !== 'sash' && pattern !== 'halves' && <path fill={shirt} d="M23 12.5h21V42H23z" />}</>}
        <path fill={trim} d="M8 27.5 19 28.5V32H8zM59 27.5 48 28.5V32h11zM25 2h17v1.5C37 5.5 30 5.5 25 3.5z" />
        <path className="shirt-fold" d="M19 28C22 40 19 50 18.5 61H15C17 50 20 38 19 28zM48 28C45 40 48 50 48.5 61H52C50 50 47 38 48 28zM17.8 30.5 19 18 20 28zM49.2 30.5 48 18 47 28z" />
      </g>
      <path d={CUT} fill="none" className="crest-edge" strokeWidth="1" />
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
