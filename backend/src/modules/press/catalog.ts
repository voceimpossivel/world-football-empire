export const LOCALES = ['pt-BR', 'en', 'es'] as const;
export type Locale = (typeof LOCALES)[number];

const result = { club: 'text', other: 'text', goalsFor: 'number', goalsAgainst: 'number' } as const;
const run = { ...result, count: 'number' } as const;
const move = { club: 'text', fromCompetition: 'text', toCompetition: 'text', season: 'text' } as const;
const scorer = { player: 'text', club: 'text', competition: 'text', season: 'text', goals: 'number' } as const;
/** O que cada modelo recebe: nomes como eram no dia (text) e números. Nada de ids, de datas de nascimento nem de dinheiro. */
export const PARAMS = {
  title_league: { club: 'text', competition: 'text', season: 'text', points: 'number' },
  title_cup: { club: 'text', competition: 'text', season: 'text' },
  season_champion: { club: 'text', competition: 'text', season: 'text' },
  promoted: move, relegated: move,
  top_scorer: scorer, top_scorer_shared: { ...scorer, count: 'number' },
  cup_upset: { club: 'text', other: 'text', competition: 'text' },
  big_win: { ...result, competition: 'text' },
  win_streak: run, loss_streak: run, unbeaten_run: run,
  transfer: { player: 'text', club: 'text', other: 'text' },
  absence: { player: 'text', club: 'text', count: 'number' },
  youth_debut: { player: 'text', club: 'text', other: 'text', age: 'number' },
  retirement: { player: 'text', club: 'text', age: 'number', count: 'number' },
} as const satisfies Record<string, Record<string, 'text' | 'number'>>;
export type Code = keyof typeof PARAMS;
export type Params<C extends Code = Code> = { -readonly [K in keyof (typeof PARAMS)[C]]: (typeof PARAMS)[C][K] extends 'number' ? number : string };

interface Template { headline: string; body: string }
/**
 * Cada frase diz só o que os parâmetros provam. As construções evitam artigo e gênero de clubes, competições e atletas, que o dado não informa.
 * Ausência não fala em lesão nem dá motivo: só o clube do atleta sabe. Título de copa não fala em final vencida: ela pode ter sido decidida por sorteio. Transferência não fala em valor: só os dois clubes o conhecem.
 */
export const TEMPLATES: Record<Locale, Record<Code, Template>> = {
  'pt-BR': {
    title_league: { headline: '{club} é campeão', body: '{competition}, temporada {season}: {club} termina em primeiro lugar, com {points} pontos.' },
    title_cup: { headline: '{club} é campeão', body: '{competition}, temporada {season}: {club} conquista o título.' },
    season_champion: { headline: 'Temporada {season} encerrada: {club} é campeão', body: '{competition} fecha a temporada {season} com {club} como campeão.' },
    promoted: { headline: '{club} conquista o acesso', body: 'Pela classificação final de {season}, {club} garante vaga para subir. Divisão atual: {fromCompetition}. Vaga conquistada: {toCompetition}.' },
    relegated: { headline: '{club} é rebaixado', body: 'Pela classificação final de {season}, {club} fica na zona de descenso. Divisão atual: {fromCompetition}. Destino: {toCompetition}.' },
    top_scorer: { headline: '{player} termina na artilharia, com {goals} gols', body: '{competition}, temporada {season}: ninguém marcou mais do que {player} ({club}), com {goals} gols.' },
    top_scorer_shared: { headline: '{player} divide a artilharia, com {goals} gols', body: '{competition}, temporada {season}: {player} ({club}) marcou {goals} gols e divide a artilharia. Atletas empatados na ponta: {count}.' },
    cup_upset: { headline: '{club} elimina {other}', body: '{competition}: {club}, de uma divisão inferior, elimina {other}, da divisão principal.' },
    big_win: { headline: '{club} goleia {other} por {goalsFor} a {goalsAgainst}', body: '{competition}: {club} {goalsFor}, {other} {goalsAgainst}.' },
    win_streak: { headline: '{club} chega a {count} vitórias seguidas', body: 'Com {goalsFor} a {goalsAgainst} sobre {other}, {club} soma {count} vitórias consecutivas em jogos oficiais.' },
    loss_streak: { headline: '{club} chega a {count} derrotas seguidas', body: 'Contra {other}, {club} fez {goalsFor} e levou {goalsAgainst}: são {count} derrotas consecutivas em jogos oficiais.' },
    unbeaten_run: { headline: '{club} chega a {count} jogos sem perder', body: 'Contra {other}, {club} fez {goalsFor} e levou {goalsAgainst}: são {count} jogos oficiais consecutivos de invencibilidade.' },
    transfer: { headline: '{club} contrata {player}', body: 'Transferência definitiva de {player}. Clube anterior: {other}. Novo clube: {club}.' },
    absence: { headline: '{club}: {player} está fora dos relacionados há {count} jogos', body: 'Titular nos {count} jogos oficiais anteriores, {player} não aparece entre os relacionados nos últimos {count}.' },
    youth_debut: { headline: '{club}: {player} estreia aos {age} anos', body: 'Contra {other}, {player} fez seu primeiro jogo oficial em uma equipe principal, aos {age} anos.' },
    retirement: { headline: '{player} encerra a carreira aos {age} anos', body: 'Último clube: {club}. Jogos oficiais por equipes principais registrados neste universo: {count}.' },
  },
  en: {
    title_league: { headline: '{club} are champions', body: '{competition}, {season} season: {club} finish in first place with {points} points.' },
    title_cup: { headline: '{club} are champions', body: '{competition}, {season} season: {club} take the title.' },
    season_champion: { headline: '{season} season over: title for {club}', body: '{competition} closes the {season} season with {club} as champions.' },
    promoted: { headline: '{club} earn promotion', body: 'On the final {season} table, {club} secure a promotion place. Current division: {fromCompetition}. Place earned: {toCompetition}.' },
    relegated: { headline: '{club} are relegated', body: 'On the final {season} table, {club} end in the relegation places. Current division: {fromCompetition}. Destination: {toCompetition}.' },
    top_scorer: { headline: '{player} finishes as top scorer with {goals} goals', body: '{competition}, {season} season: nobody scored more than {player} ({club}), with {goals} goals.' },
    top_scorer_shared: { headline: '{player} shares the scoring lead with {goals} goals', body: '{competition}, {season} season: {player} ({club}) scored {goals} goals and shares the lead. Players tied at the top: {count}.' },
    cup_upset: { headline: '{club} knock out {other}', body: '{competition}: {club}, from a lower division, knock out {other}, from the top division.' },
    big_win: { headline: '{club} thrash {other} {goalsFor}-{goalsAgainst}', body: '{competition}: {club} {goalsFor}, {other} {goalsAgainst}.' },
    win_streak: { headline: '{club} reach {count} straight wins', body: 'By beating {other} {goalsFor}-{goalsAgainst}, {club} make it {count} consecutive wins in official matches.' },
    loss_streak: { headline: '{club} reach {count} straight defeats', body: 'Against {other}, {club} scored {goalsFor} and conceded {goalsAgainst}: that is {count} consecutive defeats in official matches.' },
    unbeaten_run: { headline: '{club} reach {count} matches unbeaten', body: 'Against {other}, {club} scored {goalsFor} and conceded {goalsAgainst}: that is {count} consecutive official matches without defeat.' },
    transfer: { headline: '{club} sign {player}', body: '{player} leaves {other} for {club} on a permanent transfer.' },
    absence: { headline: '{player} missing from {club} squad for {count} matches', body: 'A starter in the previous {count} official matches, {player} has not been in the {club} matchday squad for the last {count}.' },
    youth_debut: { headline: 'At {age}, {player} debuts for {club}', body: 'Against {other}, {player} played a first official match for a senior team, at the age of {age}.' },
    retirement: { headline: '{player} retires at {age}', body: 'Last club: {club}. Official senior matches recorded in this universe: {count}.' },
  },
  es: {
    title_league: { headline: '{club} es campeón', body: '{competition}, temporada {season}: {club} termina en primer lugar, con {points} puntos.' },
    title_cup: { headline: '{club} es campeón', body: '{competition}, temporada {season}: {club} se queda con el título.' },
    season_champion: { headline: 'Temporada {season} terminada: título de {club}', body: '{competition} cierra la temporada {season} con {club} como campeón.' },
    promoted: { headline: '{club} logra el ascenso', body: 'Por la clasificación final de {season}, {club} asegura una plaza de ascenso. División actual: {fromCompetition}. Plaza lograda: {toCompetition}.' },
    relegated: { headline: '{club} desciende', body: 'Por la clasificación final de {season}, {club} queda en puestos de descenso. División actual: {fromCompetition}. Destino: {toCompetition}.' },
    top_scorer: { headline: '{player} termina al frente de la tabla de goleo, con {goals} goles', body: '{competition}, temporada {season}: nadie marcó más que {player} ({club}), con {goals} goles.' },
    top_scorer_shared: { headline: '{player} comparte el liderato de goleo, con {goals} goles', body: '{competition}, temporada {season}: {player} ({club}) marcó {goals} goles y comparte el liderato. Futbolistas empatados en lo más alto: {count}.' },
    cup_upset: { headline: '{club} elimina a {other}', body: '{competition}: {club}, de una división inferior, elimina a {other}, de la división principal.' },
    big_win: { headline: '{club} golea a {other} por {goalsFor} a {goalsAgainst}', body: '{competition}: {club} {goalsFor}, {other} {goalsAgainst}.' },
    win_streak: { headline: '{club} llega a {count} victorias seguidas', body: 'Con {goalsFor} a {goalsAgainst} ante {other}, {club} suma {count} victorias consecutivas en partidos oficiales.' },
    loss_streak: { headline: '{club} llega a {count} derrotas seguidas', body: 'Contra {other}, {club} marcó {goalsFor} y recibió {goalsAgainst}: son {count} derrotas consecutivas en partidos oficiales.' },
    unbeaten_run: { headline: '{club} llega a {count} partidos sin perder', body: 'Contra {other}, {club} marcó {goalsFor} y recibió {goalsAgainst}: son {count} partidos oficiales consecutivos sin derrota.' },
    transfer: { headline: '{club} ficha a {player}', body: '{player} cambia {other} por {club} en un traspaso definitivo.' },
    absence: { headline: '{player} lleva {count} partidos fuera de la convocatoria de {club}', body: 'Titular en los {count} partidos oficiales anteriores, {player} no figura en la convocatoria de {club} en los últimos {count}.' },
    youth_debut: { headline: 'Con {age} años, {player} debuta en {club}', body: 'Contra {other}, {player} jugó su primer partido oficial en un primer equipo, con {age} años.' },
    retirement: { headline: '{player} se retira a los {age} años', body: 'Último club: {club}. Partidos oficiales con primeros equipos registrados en este universo: {count}.' },
  },
};

/** Uma passada só: um nome que contenha chaves não é interpretado. */
export function render(locale: Locale, code: Code, params: Readonly<Record<string, string | number>>): Template {
  const t = TEMPLATES[locale][code], fill = (s: string): string => s.replace(/\{(\w+)\}/g, (_, k: string) => String(params[k]));
  return { headline: fill(t.headline), body: fill(t.body) };
}
