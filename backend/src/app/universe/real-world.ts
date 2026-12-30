import { regulations } from '../../modules/competitions/contract.ts';
import { GUESTS } from './real-guests.ts';
import { SPANISH } from './real-neighbours.ts';
import type { NamePool } from './names.ts';

const w = (s: string): string[] => s.trim().split(/\s+/);
/** Na Coreia o sobrenome vem primeiro: por isso ele ocupa aqui o lugar do prenome. */
const KOREAN: NamePool = {
  given: w(`Kim Lee Park Choi Jung Kang Cho Yoon Jang Lim Han Oh Seo Shin Kwon Hwang Ahn Song Ryu Hong Jeon Ko Moon Yang Son Bae Baek Heo Nam Shim Noh Ha Kwak Sung Cha Joo Woo Koo Min Yoo Na Jin Eom Won Chae Cheon Bang Gong`),
  family: w(`Min-jun Seo-jun Do-yun Ye-jun Si-woo Ha-jun Ji-ho Ju-won Ji-hu Jun-seo Hyun-woo Ji-hoon Jun-ho Sung-min Dong-hyun Sang-hoon Young-ho Jin-woo Min-seok Tae-hyun Woo-jin Seung-hyun Jae-hyun Min-kyu Kyung-ho
    Chang-min Dae-won Jong-soo Hyun-jun Seung-ho Jae-won Dong-jun Kwang-ho Sang-min Tae-woo Myung-jin In-sung Hyuk-jin Gyu-seong Yong-hwan Byung-chul Ki-hyun Won-jae Jung-hoon Hee-chan Se-hun Eun-seong Joon-young Chan-woo Bo-kyung`),
};
/** País com liga de ano civil fora da América do Sul. title: nome no jogo. wealth: estimativa nossa, como nos vizinhos. foreign: de onde vêm os estrangeiros. */
interface About { name: string; confederation: string; title: string; wealth: number; names: NamePool; foreign: readonly string[] }
const europe = (code: string, title: string): About => ({ ...GUESTS[code]!, confederation: 'Europa', title, foreign: ['DEN', 'NED', 'ENG', 'BRA'] });
const ABOUT: Readonly<Record<string, About>> = {
  MEX: { name: 'México', confederation: 'América do Norte e Central', title: 'Liga MX', wealth: .9, names: SPANISH, foreign: ['ARG', 'COL', 'URU', 'BRA'] },
  NOR: europe('NOR', 'Eliteserien da Noruega'), SWE: europe('SWE', 'Allsvenskan da Suécia'),
  KOR: { name: 'Coreia do Sul', confederation: 'Ásia', title: 'K League 1 da Coreia do Sul', wealth: .5, names: KOREAN, foreign: ['BRA', 'CRO', 'COL'] },
};
/** A primeira divisão desses países, com clubes do catálogo e elencos inventados. */
export const WORLD = regulations.WORLD_CALENDAR.map((n) => ({ ...n, ...ABOUT[n.code]! }));
