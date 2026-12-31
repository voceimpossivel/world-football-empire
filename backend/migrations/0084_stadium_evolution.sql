-- Evolução do estádio: divisão dos lugares por setor, serviços, drenagem, e obras de vários tipos.
ALTER TABLE infrastructure.stadium
  -- Milésimos dos lugares em cada setor; o que falta para mil são cadeiras comuns. Nulo: a divisão de costume.
  ADD COLUMN sectors jsonb,
  ADD COLUMN services int NOT NULL DEFAULT 0 CHECK (services BETWEEN 0 AND 3),
  ADD COLUMN drainage int NOT NULL DEFAULT 2 CHECK (drainage BETWEEN 1 AND 3);
-- Nenhuma fonte diz a drenagem de cada campo: a de abertura é estimada pelo tamanho da casa.
UPDATE infrastructure.stadium SET drainage = CASE WHEN capacity >= 30000 THEN 3 WHEN capacity >= 8000 THEN 2 ELSE 1 END;

ALTER TABLE infrastructure.work
  ADD COLUMN kind text NOT NULL DEFAULT 'expand' CHECK (kind IN ('expand', 'sectors', 'services', 'pitch', 'drainage')),
  -- O que passa a valer na entrega, conforme o tipo.
  ADD COLUMN sectors jsonb, ADD COLUMN surface text CHECK (surface IN ('grass', 'synthetic')), ADD COLUMN level int CHECK (level BETWEEN 1 AND 3),
  -- Sem jogo nem show até a entrega.
  ADD COLUMN closed boolean NOT NULL DEFAULT false,
  DROP CONSTRAINT work_seats_check,
  ADD CONSTRAINT work_seats_check CHECK (CASE kind WHEN 'expand' THEN seats > 0 WHEN 'sectors' THEN true ELSE seats = 0 END),
  ADD CONSTRAINT work_target_check CHECK ((kind = 'sectors') = (sectors IS NOT NULL) AND (kind = 'pitch') = (surface IS NOT NULL) AND (kind IN ('services', 'drainage')) = (level IS NOT NULL));

-- Chuva e estado do campo, decididos na abertura do dia. Campo alagado atrasa o começo ou para o jogo.
ALTER TABLE infrastructure.venue
  DROP CONSTRAINT venue_reason_check,
  ADD CONSTRAINT venue_reason_check CHECK (reason IN ('home', 'show', 'works', 'shared', 'chosen', 'demand', 'neutral')),
  ADD COLUMN rain text NOT NULL DEFAULT 'none' CHECK (rain IN ('none', 'light', 'heavy', 'storm')),
  ADD COLUMN pitch text NOT NULL DEFAULT 'dry' CHECK (pitch IN ('dry', 'wet', 'flooded')),
  ADD COLUMN stopped_at int CHECK (stopped_at BETWEEN 0 AND 90), ADD COLUMN stopped_minutes int CHECK (stopped_minutes > 0),
  ADD CONSTRAINT venue_stop_check CHECK ((pitch = 'flooded') = (stopped_at IS NOT NULL) AND (stopped_at IS NULL) = (stopped_minutes IS NULL));

-- Preço do ingresso que o clube cobra em cada tipo de jogo, em por cento do de costume. Sem linha: o de costume.
CREATE TABLE infrastructure.ticket_price (
  universe_id bigint NOT NULL, club_id bigint NOT NULL,
  kind text NOT NULL CHECK (kind IN ('regional', 'league', 'cup', 'continental', 'decisive')),
  percent int NOT NULL CHECK (percent BETWEEN 50 AND 200),
  PRIMARY KEY (club_id, kind), FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id)
);
