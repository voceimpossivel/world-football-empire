import type { Rng } from './rng.ts';

/** Uma cultura fonética inventada: os sons, as terminações e o jeito de batizar clubes. */
export interface Culture {
  onsets: string[]; vowels: string[]; codas: string[]; codaRate: number;
  given: string[]; family: string[]; city: string[]; country: string[];
  cityPrefix: string[];
  /** `$` é a cidade. */
  clubs: string[]; grounds: string[];
}
const w = (s: string): string[] => s.split(' ');
const c = (onsets: string, vowels: string, codas: string, codaRate: number, given: string, family: string, city: string, country: string, cityPrefix: string, clubs: string, grounds: string): Culture => ({
  onsets: w(onsets), vowels: w(vowels), codas: w(codas), codaRate, given: w(given), family: w(family), city: w(city), country: w(country),
  cityPrefix: w(cityPrefix), clubs: clubs.split('|'), grounds: grounds.split('|'),
});

export const CULTURES: readonly Culture[] = [
  c('b c d f g l m n p r s t v j br gr tr cl', 'a e i o a o u', 'n r l s', .25, 'ino eu aldo ico élio ado ério ano', 'eira ães osa ete ulo ares ique ondes anha ido', 'uva anta oeira ém ave ópolis edo inha', 'ória ânia úmbia éria', 'Porto Vila Nova Monte',
    'Atlético $|União $|$ Esporte|Estrela de $|Associação $|$ Futebol Clube|Operário de $|Náutico $|Juventude de $|Ferroviário $', 'Estádio $|Parque $|Campo da Várzea $'),
  c('b d f g h k l m n r s t v sk st sv br tr hj', 'a e i o u å ø y e a', 'n r l s k', .3, 'ar ik und e mar vin ulf eir', 'sund berg gaard strøm vik dal lund rud nes holt', 'havn stad vik fjell by sund elv', 'mark land heim', 'Nord Vester Øvre',
    '$ IF|$ BK|IK $|$ Ballklubb|Fjord $|$ Idrettslag|Elg $|Vestre $|$ Turn|Nordlys $', '$ Stadion|$ Arena|$ Idrettspark'),
  c('b d dr g k kr l m n p r s st t v z zl br', 'a e i o u o a', 'n r l s v', .22, 'an ek imir oslav en ko omir il', 'ov ević ak enko ić ański in ský uk ar', 'grad ovo ice nik insk ava any', 'ovia enia avia', 'Nova Stara Gorna',
    'Lokomotiv $|$ Zvezda|Metalurg $|Sokol $|$ Rudar|Torpedo $|Vagonar $|$ SK|Jedinstvo $|Granit $', 'Stadion $|$ Arena|Gradski $'),
  c('b d f g k l m n s t w y nd mb k d', 'a e i o u a é ou', 'n m l', .15, 'u a i é ou ané iko', 'mba ndé kou la ré to diako béré ssi yaté', 'kro bou ndi ssa koro dougué lé', 'andé ouma oro', 'Grand Haut Ouest',
    'Étoile de $|$ Olympique|Lions de $|Stade $|Espoir $|Jeunesse $|Ancre de $|$ Sporting|Éléphants de $|Renaissance $', 'Stade $|Stade du Marché $|Arène $'),
  c('h k m n r s sh t y ch j w', 'a e i o u a o', 'n', .18, 'ro to ki ya kai ren doru shin', 'kai tori masi garu nabe nori saku zumi hoku rane', 'saki yama hara gata shiro mine', 'shima koku naru', 'Kita Higashi Minami',
    '$ Phoenix|$ Kaigan|$ United|Blaze $|$ Harbor|$ Vento|$ Cranes|Tidal $|$ Steel|$ Athletic', '$ Dome|$ Park|$ Ground'),
  c('b d f h j k kh l m n q r s sh t z', 'a e i u a aa', 'n r l d m', .25, 'im ad ir an eel oun is ar', 'ani awi iri oud zad ari emi ouni asi', 'abad qar iya ran esh oum', 'arra estan iyah', 'Tel Bir Ras',
    'Al-Najm $|Al-Bahr $|$ Al-Jadid|Al-Sahm $|Al-Fanar $|Al-Qamar $|$ Al-Burj|Al-Rih $|Wahat $|Al-Jisr $', 'Malaab $|Estádio Al-$|Arena $'),
  c('b br c d dr f g gl h k l m n p r s t th w tr', 'a e i o u e a', 'n r l s', .25, 'an ric wyn ell or in on ard', 'ley ton worth more wick field gate combe ridge shaw', 'ford bury mouth ham stead wick dale', 'land ry more', 'North Upper Great',
    '$ Rovers|$ Town|$ Wanderers|$ Albion|$ Miners|$ Rangers|$ Swifts|$ County|$ Harriers|$ Foundry', '$ Road|$ Lane|$ Meadow'),
  c('b d f g k l m n p r s t th v x ph str', 'a e i o u a i', 'n r l s', .2, 'os is eo ias on andro eas', 'idis akis elli ucci atos ino orri etta oulis azzo', 'enza opoli yra essa ano adia ina', 'axia essia ithia', 'Nea Alta Kato',
    'Olímpia $|$ Calcio|Vigor $|Titania $|$ Azzurra|Aurora $|Pro $|$ Marina|Fortezza $|Ellas $', 'Stadio $|Arena $|Campo Vecchio $'),
];

/** Só os nomes reais mais óbvios que os sons acima poderiam produzir, e palavrões. Não substitui revisão humana. */
const BLOCKED = new Set(w(`
  brasil brazil argentina uruguai uruguay paraguai paraguay chile peru bolivia colombia equador ecuador venezuela mexico canada portugal espanha spain
  franca france italia italy alemanha germany inglaterra england escocia scotland irlanda ireland gales wales holanda holland belgica suica suecia sweden noruega norway
  dinamarca denmark danmark finlandia finland islandia iceland polonia poland russia rusia ucrania ukraine servia serbia croacia croatia eslovenia slovenia eslovaquia slovakia
  bosnia albania grecia greece turquia turkey romania bulgaria hungria hungary austria moldavia moldova moravia batavia estonia letonia latvia lituania marrocos egito egypt
  nigeria gana ghana camaroes senegal mali angola gambia zambia uganda ruanda rwanda burundi quenia kenya japao japan china coreia korea india iran iraque iraq siria libia arabia
  australia georgia armenia normandia normandy bretanha brittany britany bavaria catalunha galicia maryland zealand poland thailand switzerland netherlands luxembourg jutland
  roma milao milan turim torino napoles napoli verona parma genova siena ancona modena barcelona madri madrid sevilla valencia bilbao malaga cadiz lisboa porto braga
  paris lyon marselha marseille lille nantes monaco rennes nice londres london liverpool manchester birmingham everton burnley fulham watford southampton brentford
  sunderland newcastle blackburn bolton portsmouth plymouth bradford berlim berlin munique dortmund hamburgo bremen bergen oslo malmo viena praga belgrado zagreb split sofia
  moscou kiev atenas athens istambul ancara cairo dacar abidjan bamako acra lagos kano toquio tokyo osaka kobe nagoya kioto kyoto hiroshima toyama yokohama okayama nagasaki wakayama
  teerã teera tehran dubai riade doha bagda damasco amman lima quito bogota santos recife natal manaus olinda curitiba goiania belem
  flamengo fluminense vasco botafogo corinthians palmeiras gremio cruzeiro internacional bahia vitoria fortaleza ceara coritiba juventus inter lazio fiorentina sampdoria udinese
  arsenal chelsea tottenham ajax feyenoord psv benfica galatasaray fenerbahce besiktas celtic bayern leverkusen schalke boca river penarol olympiacos panathinaikos dinamo
  pele garrincha zico romario ronaldo ronaldinho rivaldo kaka neymar cafu socrates rivelino tostao jairzinho vinicius rodrygo endrick raphinha alisson casemiro
  maradona messi riquelme batistuta tevez aguero dimaria falcao valderrama suarez cavani forlan cruyff gullit bergkamp robben sneijder zidane platini henry mbappe griezmann
  benzema pogba kante beckham rooney gerrard lampard shearer kane bellingham saka haaland odegaard ibrahimovic modric rakitic suker lewandowski salah mane drogba etoo okocha weah
  buffon baggio maldini pirlo totti nesta eusebio figo iniesta xavi puyol casillas ramos yamal pedri beckenbauer muller klose kroos neuer matthaus nakata honda kagawa mitoma son
  puta puto porra merda bosta foda cu cus rola pau pica xota viado bicha corno cagar cagado mijo nazi hitler fuck shit cunt dick cock rape rapist anus penis vagina nigger whore slut bitch
`).filter(Boolean));
const LONG = [...BLOCKED].filter((b) => b.length >= 7);
/** Siglas de seleções conhecidas e siglas infelizes. */
const BLOCKED_CODES = new Set(w('BRA ARG URU PAR CHI PER BOL COL ECU VEN MEX USA CAN POR ESP FRA ITA GER ENG SCO IRL WAL NED BEL SUI SWE NOR DEN FIN ISL POL RUS UKR SRB CRO SVN SVK BIH ALB GRE TUR ROU BUL HUN AUT EST LVA MAR EGY NGA GHA CMR SEN MLI ANG GAM ZAM UGA RWA KEN JPN CHN KOR PRK IND IRN IRQ SYR KSA QAT UAE AUS NZL CIV TUN ALG RSA TRI PHI IDN THA VIE MAS IRE CUS CUM ASS KKK SEX PAU FDP PQP VTC'));

export const plain = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/ø/gi, 'o').toLowerCase();
export function isBlocked(name: string): boolean {
  return plain(name).split(/[^a-z]+/).some((t) => BLOCKED.has(t) || LONG.some((b) => t.includes(b)));
}

const isVowel = (ch: string): boolean => /^[aeiouy]$/.test(plain(ch));
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

function word(r: Rng, k: Culture, syllables: number, endings: string[]): string {
  let s = '', closed = false;
  for (let i = 0; i < syllables; i++) {
    let on = r.pick(k.onsets);
    while (closed && on.length > 1) on = r.pick(k.onsets);
    s += on;
    // A última vogal some se a terminação já começa por vogal, para não criar hiatos longos.
    const end = r.pick(endings);
    const last = i === syllables - 1;
    if (last && isVowel(end.charAt(0))) return capital(s + end);
    s += r.pick(k.vowels);
    closed = r.chance(k.codaRate) && !(last && end.length > 1 && !isVowel(end.charAt(1)));
    if (closed) s += r.pick(k.codas);
    if (last) return capital(s + end);
  }
  return capital(s);
}

/** Sorteia até achar um nome novo e permitido; alonga a palavra se o espaço de nomes curtos acabar. */
export function freshWord(r: Rng, k: Culture, endings: string[], used: Set<string>): string {
  for (let n = 0; n < 2000; n++) {
    const s = word(r, k, (r.chance(.45) ? 1 : 2) + Math.floor(n / 200), endings);
    if (s.length < 4 || s.length > 12 || isBlocked(s) || /(.)\1\1/.test(plain(s)) || used.has(plain(s))) continue;
    used.add(plain(s));
    return s;
  }
  throw new Error('sem nomes livres para esta cultura');
}

export interface NamePool { given: string[]; family: string[] }
export function namePool(r: Rng, k: Culture, given: number, family: number): NamePool {
  const used = new Set<string>();
  return { given: Array.from({ length: given }, () => freshWord(r, k, k.given, used)), family: Array.from({ length: family }, () => freshWord(r, k, k.family, used)) };
}

/** Alguns nomes são mais comuns que outros, como em qualquer país; o nome completo nunca se repete no universo. */
export function personName(r: Rng, p: NamePool, used: Set<string>): string {
  const common = (l: string[]): string => { const u = r.unit(); return l[Math.floor(l.length * u * (.4 + .6 * u))]!; };
  for (let n = 0; ; n++) {
    // País com milhares de atletas esgota as combinações de um nome e dois sobrenomes: entra o nome composto.
    const first = n > 60 ? `${common(p.given)}-${common(p.given)}` : common(p.given);
    const full = `${first} ${common(p.family)}${n > 20 || r.chance(.12) ? ` ${common(p.family)}` : ''}`;
    const [, a, b] = full.split(' ');
    if (a === b || used.has(plain(full))) continue;
    used.add(plain(full));
    return full;
  }
}

/** Sigla de três letras tirada do nome, única no conjunto. */
export function shortCode(r: Rng, name: string, used: Set<string>): string {
  const l = plain(name).replace(/[^a-z]/g, '').toUpperCase();
  for (let n = 0; n < 500; n++) {
    const i = n === 0 ? 1 : r.int(1, l.length - 2), j = n === 0 ? 2 : r.int(i + 1, l.length - 1);
    const code = n < 400 ? l.charAt(0) + l.charAt(i) + l.charAt(j) : l.charAt(r.int(0, l.length - 1)) + l.charAt(i) + l.charAt(j) + l.charAt(r.int(0, l.length - 1));
    if (BLOCKED_CODES.has(code) || used.has(code)) continue;
    used.add(code);
    return code;
  }
  throw new Error(`sem sigla livre para ${name}`);
}
