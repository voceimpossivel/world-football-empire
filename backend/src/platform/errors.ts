/**
 * Política de erros. O código é contrato estável: o cliente decide por ele e traduz a mensagem.
 * Erro fora deste catálogo é defeito: vira `internal`, sem detalhe para o cliente, com registro no servidor.
 */
export const ERRORS = {
  invalid_request: { status: 400, retry: false },
  unauthenticated: { status: 401, retry: false },
  login_token_invalid: { status: 401, retry: false },
  forbidden: { status: 403, retry: false },
  route_not_found: { status: 404, retry: false },
  club_not_found: { status: 404, retry: false },
  team_not_found: { status: 404, retry: false },
  player_not_found: { status: 404, retry: false },
  edition_not_found: { status: 404, retry: false },
  /** Código errado, trocado ou vencido: a resposta não diz qual. */
  world_invite_not_found: { status: 404, retry: false },
  universe_not_found: { status: 404, retry: false },
  match_not_found: { status: 404, retry: false },
  negotiation_not_found: { status: 404, retry: false },
  session_not_found: { status: 404, retry: false },
  invite_not_found: { status: 404, retry: false },
  show_not_found: { status: 404, retry: false },
  fixture_not_found: { status: 404, retry: false },
  stadium_not_found: { status: 404, retry: false },
  idol_not_found: { status: 404, retry: false },
  post_not_found: { status: 404, retry: false },
  tryout_not_found: { status: 404, retry: false },
  loan_not_found: { status: 404, retry: false },
  /** Também quando o apelido não é o daquele número: a resposta não diz qual dos dois existe. */
  user_not_found: { status: 404, retry: false },
  login_token_used: { status: 409, retry: false },
  handle_taken: { status: 409, retry: false },
  /** Outra pessoa gravou antes: leia de novo antes de decidir. */
  version_conflict: { status: 409, retry: false },
  /** Só um mundo é criado por vez na instalação. */
  world_being_created: { status: 409, retry: false },
  /** Já há mundos demais. fields: person (os que ela criou), week (os que pediu nestes dias) ou server. */
  world_limit: { status: 409, retry: false },
  world_full: { status: 409, retry: false },
  /** O mundo anda pela hora marcada, ou a pessoa não tem clube nele. */
  not_your_pace: { status: 409, retry: false },
  /** O dia está sendo calculado: o que se decide no clube espera ele virar. */
  day_closing: { status: 409, retry: true },
  club_taken: { status: 409, retry: false },
  club_not_claimable: { status: 409, retry: false },
  sponsor_closed: { status: 409, retry: false },
  job_offer_not_found: { status: 404, retry: false },
  already_has_club: { status: 409, retry: false },
  /** Largou outro clube deste universo há pouco. fields: retry_on:<dia do mundo>. */
  club_cooldown: { status: 409, retry: false },
  role_already_held: { status: 409, retry: false },
  /** O proprietário não sai: larga o clube ou o transfere. */
  last_owner: { status: 409, retry: false },
  /** Recusado, cancelado, vencido, ou quem convidou já não pode dar o cargo. */
  invite_closed: { status: 409, retry: false },
  invite_limit: { status: 409, retry: false },
  transfer_pending: { status: 409, retry: false },
  match_not_live: { status: 409, retry: false },
  match_not_completed: { status: 409, retry: false },
  replay_unavailable: { status: 409, retry: false },
  order_undone: { status: 409, retry: false },
  order_limit: { status: 409, retry: false },
  match_over: { status: 409, retry: false },
  window_closed: { status: 409, retry: false },
  already_negotiating: { status: 409, retry: false },
  /** Outra conversa por este atleta já terminou hoje. */
  talked_today: { status: 409, retry: false },
  /** O vendedor não ouve este clube por um tempo. fields: until:<dia>. */
  offers_blocked: { status: 409, retry: false },
  negotiation_closed: { status: 409, retry: false },
  not_your_turn: { status: 409, retry: false },
  /** A mesma pessoa já falou pelo outro clube nesta negociação. */
  both_sides: { status: 409, retry: false },
  /** Estes dois clubes de pessoas já fecharam entre si o que podiam nesta janela. fields: maximum:<negócios>. */
  pair_limit: { status: 409, retry: false },
  /** Em fields, debt_agreement: o clube tem dinheiro, mas está em acordo de dívida e não pode comprar. */
  insufficient_funds: { status: 409, retry: false },
  /** Preço longe demais da avaliação do mercado. fields: feeCents, minimum:<centavos>, maximum:<centavos>. */
  price_out_of_range: { status: 409, retry: false },
  /** O salário levaria a folha do clube além do que ele sustenta; em acordo de dívida, o teto é menor. */
  payroll_limit: { status: 409, retry: false },
  /** Acima do maior salário que se paga neste mundo. fields: wageCentsMonth, maximum:<centavos>. */
  wage_limit: { status: 409, retry: false },
  /** O motivo vem em fields: seller.minimum, seller.goalkeepers, buyer.maximum, buyer.over_age; dentro do clube, from.* e to.*. */
  squad_limit: { status: 409, retry: false },
  /** O motivo vem em fields: under_16, foreign_minor, retired, no_contract, moved_this_window, has_contract, own_player, released_this_season, not_started. */
  player_not_transferable: { status: 409, retry: false },
  /** O atleta já respondeu três propostas deste clube no mês. fields: retry_on:<dia>. */
  offer_limit: { status: 409, retry: false },
  /** Proposta de show já respondida ou vencida. */
  offer_closed: { status: 409, retry: false },
  /** O motivo vem em fields: show, other_game, neutral, too_late. */
  venue_unavailable: { status: 409, retry: false },
  /** O motivo vem em fields: not_tenant, human, shared, nowhere. */
  tenancy_unavailable: { status: 409, retry: false },
  /** O motivo vem em fields: not_owner, under_way, too_big. */
  work_unavailable: { status: 409, retry: false },
  /** Cedo demais para repetir: conversa, papel no elenco ou capitão. fields: retry_on:<dia>; team quando o limite é da equipe. */
  too_soon: { status: 409, retry: false },
  /** O clube fez uma peneira há pouco. fields: retry_on:<dia>. */
  tryout_limit: { status: 409, retry: false },
  work_limit: { status: 409, retry: false },
  /** A peneira já fechou, ou o clube já assinou com quantos podia. fields: closed, signed_limit. */
  tryout_closed: { status: 409, retry: false },
  /** O motivo vem em fields: too_late, under_18, injured, contract_ending (renove antes), on_loan, ended, too_soon com retry_on:<dia>, host_not_available, host_abroad, host_debt, host_full, host_no_place, not_offered, guests_limit com maximum:<n>. */
  loan_refused: { status: 409, retry: false },
  /** O cargo tem alguém sem data para sair: encerre antes. */
  post_taken: { status: 409, retry: false },
  candidate_gone: { status: 409, retry: false },
  /** O motivo vem em fields: deceased, other_post. */
  idol_unavailable: { status: 409, retry: false },
  conflict: { status: 409, retry: true },
  payload_too_large: { status: 413, retry: false },
  rate_limited: { status: 429, retry: true },
  internal: { status: 500, retry: false },
  login_unavailable: { status: 503, retry: true },
  match_server_unavailable: { status: 503, retry: true },
  replay_busy: { status: 503, retry: true },
} as const;
export type ErrorCode = keyof typeof ERRORS;

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly fields: string[];
  constructor(code: ErrorCode, fields: string[] = []) {
    super(code);
    this.code = code;
    this.fields = fields;
  }
}

/** Corpo no formato RFC 9457 (application/problem+json). */
export interface Problem { type: string; status: number; code: ErrorCode; retry: boolean; requestId: string; fields?: string[] }

export function toProblem(e: unknown, requestId: string): Problem {
  const pg = (e as { code?: unknown } | null)?.code;
  // Serialização, deadlock ou espera longa demais por uma trava: a transação foi desfeita e pode ser repetida com a mesma chave.
  const err = e instanceof AppError ? e : new AppError(pg === '40001' || pg === '40P01' || pg === '55P03' ? 'conflict' : 'internal');
  const { status, retry } = ERRORS[err.code];
  return { type: `urn:wfe:error:${err.code}`, status, code: err.code, retry, requestId, ...(err.fields.length ? { fields: err.fields } : {}) };
}
