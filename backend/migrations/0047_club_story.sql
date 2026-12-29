-- ===== história real dos clubes e seus ídolos =====

-- Texto próprio, em português, escrito a partir da página em history_source. Nulo em clube inventado.
ALTER TABLE clubs.club
  -- Estado ou província, na sigla do país: UF no Brasil. Nulo onde não se sabe ou não se usa.
  ADD COLUMN region text CHECK (region ~ '^[A-Z0-9]{1,5}$'),
  ADD COLUMN founded_on date,
  ADD COLUMN history text CHECK (history <> ''),
  ADD COLUMN history_source text CHECK (history_source ~ '^https://'),
  ADD CONSTRAINT founded_agrees CHECK (founded_on IS NULL OR extract(year FROM founded_on) = founded_year),
  ADD CONSTRAINT history_has_source CHECK ((history IS NULL) = (history_source IS NULL));

-- Ex-atletas de verdade: só nome, setor e passagem pelo clube. Estar aqui não quer dizer que a pessoa autorizou nada.
CREATE TABLE staff.idol (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL, club_id bigint NOT NULL,
  name text NOT NULL CHECK (name <> ''),
  line text NOT NULL CHECK (line IN ('GK', 'DF', 'MF', 'FW')),
  from_year smallint CHECK (from_year BETWEEN 1890 AND 2100), to_year smallint CHECK (to_year BETWEEN 1890 AND 2100), CHECK (from_year <= to_year),
  -- Falecido fica só na história: nunca pode ser chamado para um cargo.
  deceased boolean NOT NULL,
  content_origin text NOT NULL CHECK (content_origin IN ('licensed', 'public', 'procedural', 'custom', 'community')),
  UNIQUE (club_id, name),
  UNIQUE (universe_id, club_id, id, name, deceased),  -- alvo da chave de staff.post_term
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id)
);
CREATE INDEX idol_universe ON staff.idol (universe_id);
