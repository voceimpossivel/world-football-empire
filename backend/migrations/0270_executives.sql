-- Dirigentes contratáveis (presidente e diretor): mercado, contrato, traços escondidos e avaliações mensais.
-- Faixa 0270 a 0279 (dada pelo portão). Traços nunca saem na API (ver rules.ts publicView).
CREATE SCHEMA executives;

-- Um dirigente. club_id nulo = livre no mercado. Traços só no servidor.
CREATE TABLE executives.executive (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL,
  club_id bigint,
  role text NOT NULL CHECK (role IN ('president', 'director')),
  name text NOT NULL,
  sex text CHECK (sex IN ('f', 'm')),
  age smallint CHECK (age BETWEEN 40 AND 70),
  salary integer NOT NULL CHECK (salary >= 0),
  contract_until date,
  state text NOT NULL DEFAULT 'free' CHECK (state IN ('free', 'active', 'dismissed')),
  honesty smallint NOT NULL CHECK (honesty BETWEEN 0 AND 100),
  competence smallint NOT NULL CHECK (competence BETWEEN 0 AND 100),
  ambition smallint NOT NULL CHECK (ambition BETWEEN 0 AND 100),
  CHECK ((state = 'active') = (club_id IS NOT NULL)),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id)
);
-- No máximo um presidente e um diretor ativos por clube.
CREATE UNIQUE INDEX one_active_role_per_club ON executives.executive (club_id, role) WHERE state = 'active';
CREATE INDEX executive_market ON executives.executive (universe_id) WHERE state = 'free';

-- Avaliações do mês (finanças, negociação, base, torcida), de 0 a 100.
CREATE TABLE executives.evaluation (
  executive_id bigint NOT NULL REFERENCES executives.executive (id) ON DELETE CASCADE,
  day date NOT NULL,
  finance smallint NOT NULL CHECK (finance BETWEEN 0 AND 100),
  negotiation smallint NOT NULL CHECK (negotiation BETWEEN 0 AND 100),
  youth smallint NOT NULL CHECK (youth BETWEEN 0 AND 100),
  fans smallint NOT NULL CHECK (fans BETWEEN 0 AND 100),
  PRIMARY KEY (executive_id, day)
);

-- Contratações e demissões, para o histórico do clube.
CREATE TABLE executives.move (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL,
  club_id bigint NOT NULL,
  executive_id bigint NOT NULL REFERENCES executives.executive (id),
  kind text NOT NULL CHECK (kind IN ('hired', 'dismissed')),
  day date NOT NULL,
  fee integer NOT NULL CHECK (fee >= 0),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id)
);
