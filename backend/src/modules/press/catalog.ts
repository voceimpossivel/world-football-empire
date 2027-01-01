export const LOCALES = ['pt-BR', 'en', 'es'] as const;
export type Locale = (typeof LOCALES)[number];

const result = { club: 'text', other: 'text', goalsFor: 'number', goalsAgainst: 'number' } as const;
const run = { ...result, count: 'number' } as const;
const move = { club: 'text', fromCompetition: 'text', toCompetition: 'text', season: 'text' } as const;
const moved = { club: 'text', other: 'text', stadium: 'text', competition: 'text' } as const;
const scorer = { player: 'text', club: 'text', competition: 'text', season: 'text', goals: 'number' } as const;
/** O que cada modelo recebe: nomes como eram no dia (text) e números. Nada de ids, de datas de nascimento nem de dinheiro. */
export const PARAMS = {
  title_league: { club: 'text', competition: 'text', season: 'text', points: 'number' },
  title_cup: { club: 'text', competition: 'text', season: 'text' },
  runner_up: { club: 'text', other: 'text', competition: 'text', season: 'text' },
  season_champion: { club: 'text', competition: 'text', season: 'text' },
  promoted: move, relegated: move,
  top_scorer: scorer, top_scorer_shared: { ...scorer, count: 'number' },
  cup_upset: { club: 'text', other: 'text', competition: 'text' },
  big_win: { ...result, competition: 'text' },
  win_streak: run, loss_streak: run, unbeaten_run: run,
  transfer: { player: 'text', club: 'text', other: 'text' }, loan: { player: 'text', club: 'text', other: 'text' }, statement: { player: 'text', club: 'text' },
  pre_contract: { player: 'text', club: 'text', other: 'text' }, courted: { player: 'text', club: 'text', other: 'text' },
  signing: { player: 'text', club: 'text' }, renewal: { player: 'text', club: 'text' },
  absence: { player: 'text', club: 'text', count: 'number' },
  youth_debut: { player: 'text', club: 'text', other: 'text', age: 'number' },
  retirement: { player: 'text', club: 'text', age: 'number', count: 'number' },
  season_over: { club: 'text', season: 'text', next: 'text' }, season_over_autumn: { club: 'text', season: 'text', next: 'text' },
  manager_dismissed: { club: 'text' },
  stadium_show: { club: 'text', stadium: 'text', count: 'number' },
  moved_by_show: moved, moved_match: moved,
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
    runner_up: { headline: '{club} é vice-campeão', body: '{competition}, temporada {season}: {club} perde a decisão, e o título fica com {other}.' },
    season_champion: { headline: '{competition} {season}: {club} é campeão', body: '{competition} fecha a temporada {season} com {club} como campeão.' },
    promoted: { headline: '{club} conquista o acesso', body: 'Pela classificação final de {season}, {club} garante vaga para subir. Divisão atual: {fromCompetition}. Vaga conquistada: {toCompetition}.' },
    relegated: { headline: '{club} é rebaixado', body: 'Pela classificação final de {season}, {club} fica na zona de descenso. Divisão atual: {fromCompetition}. Destino: {toCompetition}.' },
    top_scorer: { headline: '{competition}: {player} é o artilheiro, com {goals} gols', body: '{competition}, temporada {season}: ninguém marcou mais do que {player} ({club}), com {goals} gols.' },
    top_scorer_shared: { headline: '{competition}: {player} divide a artilharia, com {goals} gols', body: '{competition}, temporada {season}: {player} ({club}) marcou {goals} gols e divide a artilharia. Atletas empatados na ponta: {count}.' },
    cup_upset: { headline: '{club} elimina {other}', body: '{competition}: {club}, de uma divisão inferior, elimina {other}, da divisão principal.' },
    big_win: { headline: '{club} goleia {other} por {goalsFor} a {goalsAgainst}', body: '{competition}: {club} {goalsFor}, {other} {goalsAgainst}.' },
    win_streak: { headline: '{club} chega a {count} vitórias seguidas', body: 'Com {goalsFor} a {goalsAgainst} sobre {other}, {club} soma {count} vitórias consecutivas em jogos oficiais.' },
    loss_streak: { headline: '{club} chega a {count} derrotas seguidas', body: 'Contra {other}, {club} fez {goalsFor} e levou {goalsAgainst}: são {count} derrotas consecutivas em jogos oficiais.' },
    unbeaten_run: { headline: '{club} chega a {count} jogos sem perder', body: 'Contra {other}, {club} fez {goalsFor} e levou {goalsAgainst}: são {count} jogos oficiais consecutivos de invencibilidade.' },
    transfer: { headline: '{club} contrata {player}', body: 'Transferência definitiva de {player}. Clube anterior: {other}. Novo clube: {club}.' },
    pre_contract: { headline: '{player} assina pré-contrato com {club}', body: 'O contrato com {other} acaba no fim do ano, e {player} troca de clube sem custo de transferência. Novo clube a partir de janeiro: {club}.' },
    courted: { headline: '{club} procura {player}', body: '{player} está nos últimos meses de contrato com {other} e ouviu uma proposta de {club} para a próxima temporada.' },
    statement: { headline: '{player} diz que quer sair', body: 'Em declaração à imprensa, {player} disse que quer deixar o {club}.' },
    manager_dismissed: { headline: '{club} demite quem dirigia o time', body: 'A diretoria de {club} encerra o trabalho depois de três reuniões seguidas de cobrança.' },
    signing: { headline: '{club} contrata {player}', body: '{player} estava sem clube e assinou com {club}.' }, renewal: { headline: '{player} renova com {club}', body: '{player} assinou um novo contrato com {club}.' },
    loan: { headline: '{club} recebe {player} por empréstimo', body: 'O contrato continua com {other}. O empréstimo vale até o fim do ano.' },
    absence: { headline: '{club}: {player} está fora dos relacionados há {count} jogos', body: 'Titular nos {count} jogos oficiais anteriores, {player} não aparece entre os relacionados nos últimos {count}.' },
    youth_debut: { headline: '{club}: {player} estreia aos {age} anos', body: 'Contra {other}, {player} fez seu primeiro jogo oficial em uma equipe principal, aos {age} anos.' },
    retirement: { headline: '{player} encerra a carreira aos {age} anos', body: 'Último clube: {club}. Jogos oficiais por equipes principais registrados neste universo: {count}.' },
    season_over: { headline: '{club}: temporada encerrada', body: 'Acabaram os jogos de {season}: {club} não tem partida marcada. A próxima temporada começa em janeiro de {next}. Até lá dá para fazer obras, planejar o elenco (contratações nas datas da janela) e cuidar da base, se o clube tiver uma.' },
    season_over_autumn: { headline: '{club}: temporada encerrada', body: 'Acabaram os jogos de {season}: {club} não tem partida marcada. A próxima temporada começa entre julho e agosto de {next}. Até lá dá para fazer obras, planejar o elenco (contratações nas datas da janela) e cuidar da base, se o clube tiver uma.' },
    stadium_show: { headline: '{stadium} recebe show', body: 'Casa de {club} fica com a produção do evento nestes dias. Noites de show: {count}.' },
    moved_by_show: { headline: '{club} joga em {stadium} por causa de show', body: '{competition}: com a própria casa ocupada por um show, {club} recebeu {other} em outro estádio, {stadium}.' },
    moved_match: { headline: '{club} leva jogo para {stadium}', body: '{competition}: {club} trocou a própria casa por {stadium} para receber {other}.' },
  },
  en: {
    title_league: { headline: '{club} are champions', body: '{competition}, {season} season: {club} finish in first place with {points} points.' },
    title_cup: { headline: '{club} are champions', body: '{competition}, {season} season: {club} take the title.' },
    runner_up: { headline: '{club} finish as runners-up', body: '{competition}, {season} season: {club} lose the final, and the title goes to {other}.' },
    season_champion: { headline: '{competition} {season}: title for {club}', body: '{competition} closes the {season} season with {club} as champions.' },
    promoted: { headline: '{club} earn promotion', body: 'On the final {season} table, {club} secure a promotion place. Current division: {fromCompetition}. Place earned: {toCompetition}.' },
    relegated: { headline: '{club} are relegated', body: 'On the final {season} table, {club} end in the relegation places. Current division: {fromCompetition}. Destination: {toCompetition}.' },
    top_scorer: { headline: '{competition}: {player} is top scorer with {goals} goals', body: '{competition}, {season} season: nobody scored more than {player} ({club}), with {goals} goals.' },
    top_scorer_shared: { headline: '{competition}: {player} shares the scoring lead with {goals} goals', body: '{competition}, {season} season: {player} ({club}) scored {goals} goals and shares the lead. Players tied at the top: {count}.' },
    cup_upset: { headline: '{club} knock out {other}', body: '{competition}: {club}, from a lower division, knock out {other}, from the top division.' },
    big_win: { headline: '{club} thrash {other} {goalsFor}-{goalsAgainst}', body: '{competition}: {club} {goalsFor}, {other} {goalsAgainst}.' },
    win_streak: { headline: '{club} reach {count} straight wins', body: 'By beating {other} {goalsFor}-{goalsAgainst}, {club} make it {count} consecutive wins in official matches.' },
    loss_streak: { headline: '{club} reach {count} straight defeats', body: 'Against {other}, {club} scored {goalsFor} and conceded {goalsAgainst}: that is {count} consecutive defeats in official matches.' },
    unbeaten_run: { headline: '{club} reach {count} matches unbeaten', body: 'Against {other}, {club} scored {goalsFor} and conceded {goalsAgainst}: that is {count} consecutive official matches without defeat.' },
    transfer: { headline: '{club} sign {player}', body: '{player} leaves {other} for {club} on a permanent transfer.' },
    pre_contract: { headline: '{player} signs a pre-contract with {club}', body: 'With the {other} deal expiring at the end of the year, {player} moves on a free transfer and joins {club} in January.' },
    courted: { headline: '{club} approach {player}', body: '{player} is in the final months of a contract with {other} and has listened to an offer from {club} for next season.' },
    statement: { headline: '{player} asks to leave', body: '{player} told the press about a wish to leave {club}.' },
    manager_dismissed: { headline: '{club} sack their manager', body: 'The {club} board ends the job after three monthly reviews in a row without confidence.' },
    signing: { headline: '{club} sign {player}', body: '{player} was without a club and has signed for {club}.' }, renewal: { headline: '{player} stays at {club}', body: '{player} has signed a new contract with {club}.' },
    loan: { headline: '{club} take {player} on loan', body: '{other} keep the contract. The loan runs until the end of the year.' },
    absence: { headline: '{player} missing from {club} squad for {count} matches', body: 'A starter in the previous {count} official matches, {player} has not been in the {club} matchday squad for the last {count}.' },
    youth_debut: { headline: 'At {age}, {player} debuts for {club}', body: 'Against {other}, {player} played a first official match for a senior team, at the age of {age}.' },
    retirement: { headline: '{player} retires at {age}', body: 'Last club: {club}. Official senior matches recorded in this universe: {count}.' },
    season_over: { headline: '{club}: season over', body: '{season} is over: {club} has no match on the calendar. The next season starts in January {next}. Until then you can build, plan the squad (signings within the transfer window) and work on the academy, if the club has one.' },
    season_over_autumn: { headline: '{club}: season over', body: '{season} is over: {club} has no match on the calendar. The next season starts in July or August {next}. Until then you can build, plan the squad (signings within the transfer window) and work on the academy, if the club has one.' },
    stadium_show: { headline: 'Concert at {stadium}', body: 'The home of {club} is in the hands of the event crew. Show nights: {count}.' },
    moved_by_show: { headline: 'Concert sends {club} to {stadium}', body: '{competition}: with a concert at their own ground, {club} hosted {other} at another stadium, {stadium}.' },
    moved_match: { headline: '{club} move match to {stadium}', body: '{competition}: {club} swapped their own ground for {stadium} to host {other}.' },
  },
  es: {
    title_league: { headline: '{club} es campeón', body: '{competition}, temporada {season}: {club} termina en primer lugar, con {points} puntos.' },
    title_cup: { headline: '{club} es campeón', body: '{competition}, temporada {season}: {club} se queda con el título.' },
    runner_up: { headline: '{club} es subcampeón', body: '{competition}, temporada {season}: {club} pierde la definición y el título queda en manos de {other}.' },
    season_champion: { headline: '{competition} {season}: título de {club}', body: '{competition} cierra la temporada {season} con {club} como campeón.' },
    promoted: { headline: '{club} logra el ascenso', body: 'Por la clasificación final de {season}, {club} asegura una plaza de ascenso. División actual: {fromCompetition}. Plaza lograda: {toCompetition}.' },
    relegated: { headline: '{club} desciende', body: 'Por la clasificación final de {season}, {club} queda en puestos de descenso. División actual: {fromCompetition}. Destino: {toCompetition}.' },
    top_scorer: { headline: '{competition}: {player} es el máximo goleador, con {goals} goles', body: '{competition}, temporada {season}: nadie marcó más que {player} ({club}), con {goals} goles.' },
    top_scorer_shared: { headline: '{competition}: {player} comparte el liderato de goleo, con {goals} goles', body: '{competition}, temporada {season}: {player} ({club}) marcó {goals} goles y comparte el liderato. Futbolistas empatados en lo más alto: {count}.' },
    cup_upset: { headline: '{club} elimina a {other}', body: '{competition}: {club}, de una división inferior, elimina a {other}, de la división principal.' },
    big_win: { headline: '{club} golea a {other} por {goalsFor} a {goalsAgainst}', body: '{competition}: {club} {goalsFor}, {other} {goalsAgainst}.' },
    win_streak: { headline: '{club} llega a {count} victorias seguidas', body: 'Con {goalsFor} a {goalsAgainst} ante {other}, {club} suma {count} victorias consecutivas en partidos oficiales.' },
    loss_streak: { headline: '{club} llega a {count} derrotas seguidas', body: 'Contra {other}, {club} marcó {goalsFor} y recibió {goalsAgainst}: son {count} derrotas consecutivas en partidos oficiales.' },
    unbeaten_run: { headline: '{club} llega a {count} partidos sin perder', body: 'Contra {other}, {club} marcó {goalsFor} y recibió {goalsAgainst}: son {count} partidos oficiales consecutivos sin derrota.' },
    transfer: { headline: '{club} ficha a {player}', body: '{player} cambia {other} por {club} en un traspaso definitivo.' },
    pre_contract: { headline: '{player} firma un precontrato con {club}', body: 'El contrato con {other} termina a fin de año y {player} cambia de club sin costo de traspaso. Nuevo club desde enero: {club}.' },
    courted: { headline: '{club} busca a {player}', body: '{player} está en los últimos meses de contrato con {other} y escuchó una propuesta de {club} para la próxima temporada.' },
    statement: { headline: '{player} dice que quiere salir', body: '{player} declaró a la prensa que quiere dejar {club}.' },
    manager_dismissed: { headline: '{club} destituye a su entrenador', body: 'La directiva de {club} termina el trabajo tras tres reuniones seguidas sin confianza.' },
    signing: { headline: '{club} ficha a {player}', body: '{player} estaba sin club y firmó con {club}.' }, renewal: { headline: '{player} renueva con {club}', body: '{player} firmó un nuevo contrato con {club}.' },
    loan: { headline: '{club} recibe a {player} en préstamo', body: 'El contrato sigue en manos de {other}. La cesión vale hasta fin de año.' },
    absence: { headline: '{player} lleva {count} partidos fuera de la convocatoria de {club}', body: 'Titular en los {count} partidos oficiales anteriores, {player} no figura en la convocatoria de {club} en los últimos {count}.' },
    youth_debut: { headline: 'Con {age} años, {player} debuta en {club}', body: 'Contra {other}, {player} jugó su primer partido oficial en un primer equipo, con {age} años.' },
    retirement: { headline: '{player} se retira a los {age} años', body: 'Último club: {club}. Partidos oficiales con primeros equipos registrados en este universo: {count}.' },
    season_over: { headline: '{club}: temporada terminada', body: 'Terminaron los partidos de {season}: {club} no tiene partido programado. La próxima temporada empieza en enero de {next}. Hasta entonces puedes hacer obras, planear la plantilla (fichajes en las fechas de la ventana) y trabajar la cantera, si el club tiene una.' },
    season_over_autumn: { headline: '{club}: temporada terminada', body: 'Terminaron los partidos de {season}: {club} no tiene partido programado. La próxima temporada empieza entre julio y agosto de {next}. Hasta entonces puedes hacer obras, planear la plantilla (fichajes en las fechas de la ventana) y trabajar la cantera, si el club tiene una.' },
    stadium_show: { headline: 'Concierto en {stadium}', body: 'La casa de {club} queda en manos de la producción del evento. Noches de concierto: {count}.' },
    moved_by_show: { headline: '{club} juega en {stadium} por un concierto', body: '{competition}: con su propia casa ocupada por un concierto, {club} recibió a {other} en otro estadio, {stadium}.' },
    moved_match: { headline: '{club} lleva su partido a {stadium}', body: '{competition}: {club} cambió su propia casa por {stadium} para recibir a {other}.' },
  },
};

/** Uma passada só: um nome que contenha chaves não é interpretado. */
export function render(locale: Locale, code: Code, params: Readonly<Record<string, string | number>>): Template {
  const t = TEMPLATES[locale][code], fill = (s: string): string => s.replace(/\{(\w+)\}/g, (_, k: string) => String(params[k]));
  return { headline: fill(t.headline), body: fill(t.body) };
}
