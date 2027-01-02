-- Veredito mensal da diretoria do clube da IA (treinador). Só o último veredito: a régua é a mesma do clube de pessoa.
-- Faixa de diretoria: 0260 a 0279 (dada pelo coordenador).
CREATE TABLE board.coach_review (
  club_id bigint PRIMARY KEY REFERENCES clubs.club (id) ON DELETE CASCADE,
  universe_id bigint NOT NULL,
  day date NOT NULL,
  verdict text NOT NULL CHECK (verdict IN ('ok', 'warning', 'ultimatum'))
);
