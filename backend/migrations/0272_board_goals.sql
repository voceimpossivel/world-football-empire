-- Metas da diretoria: a cobrança no meio e no fim do ano e a confiança do clube com a diretoria.
-- Faixa de metas: 0272 (depois de executives 0270 e scandal 0271, que precisam existir antes). Regra em src/modules/executives/board-goals.ts.

CREATE TABLE executives.board_goal (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL,
  club_id bigint NOT NULL,
  season integer NOT NULL CHECK (season >= 2000),
  checkpoint text NOT NULL CHECK (checkpoint IN ('mid', 'end')),
  goal integer NOT NULL CHECK (goal >= 1),
  position integer NOT NULL CHECK (position >= 1),
  status text NOT NULL CHECK (status IN ('ontrack', 'behind', 'met', 'missed')),
  UNIQUE (club_id, season, checkpoint)
);

-- Confiança da diretoria no clube (0 a 100). Ultimato não tira o clube de quem joga; só fica registrado.
CREATE TABLE executives.board_confidence (
  club_id bigint PRIMARY KEY,
  universe_id bigint NOT NULL,
  value integer NOT NULL DEFAULT 60 CHECK (value BETWEEN 0 AND 100),
  budget_cut numeric(6, 4) NOT NULL DEFAULT 0 CHECK (budget_cut >= 0 AND budget_cut <= 1),
  ultimatum_season integer
);
