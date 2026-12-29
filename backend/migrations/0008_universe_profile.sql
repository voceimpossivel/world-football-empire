-- Posição do atleta. O padrão existe só para as linhas anteriores a esta migração e para quem ainda não informa posição.
ALTER TABLE players.player
  ADD COLUMN position text NOT NULL DEFAULT 'CM' CHECK (position IN ('GK','RB','CB','LB','DM','CM','AM','RW','LW','ST')),
  ADD COLUMN secondary_positions text[] NOT NULL DEFAULT '{}',
  -- Goleiro não improvisa na linha, nem o contrário.
  ADD CONSTRAINT secondary_positions_valid CHECK (
    secondary_positions <@ ARRAY['RB','CB','LB','DM','CM','AM','RW','LW','ST'] AND position <> ALL (secondary_positions)
    AND array_position(secondary_positions, NULL) IS NULL AND cardinality(secondary_positions) <= CASE position WHEN 'GK' THEN 0 ELSE 3 END);

-- Perfil do clube. Cidade, fundação e estádio ficam nulos quando não são conhecidos: nada é inventado para linhas antigas.
ALTER TABLE clubs.club
  ADD COLUMN reputation smallint NOT NULL DEFAULT 50 CHECK (reputation BETWEEN 1 AND 100),
  ADD COLUMN profile text NOT NULL DEFAULT 'conservative' CHECK (profile IN
    ('developer', 'buyer', 'seller', 'indebted', 'investor', 'traditional', 'rebuilding', 'conservative')),
  ADD COLUMN primary_color text NOT NULL DEFAULT '#1F2937' CHECK (primary_color ~ '^#[0-9A-F]{6}$'),
  ADD COLUMN secondary_color text NOT NULL DEFAULT '#FFFFFF' CHECK (secondary_color ~ '^#[0-9A-F]{6}$'),
  ADD COLUMN city text CHECK (city <> ''),
  ADD COLUMN founded_year smallint CHECK (founded_year BETWEEN 1800 AND 2200),
  ADD COLUMN stadium_name text CHECK (stadium_name <> ''),
  ADD COLUMN stadium_capacity int CHECK (stadium_capacity BETWEEN 100 AND 200000),
  ADD CONSTRAINT colors_differ CHECK (primary_color <> secondary_color),
  ADD CONSTRAINT stadium_complete CHECK ((stadium_name IS NULL) = (stadium_capacity IS NULL));

-- tier 1 é a divisão principal. Copa nunca tem divisão; liga sem divisão conhecida fica com nulo.
ALTER TABLE competitions.competition
  ADD COLUMN tier smallint CHECK (tier BETWEEN 1 AND 20),
  ADD COLUMN format text NOT NULL DEFAULT 'league' CHECK (format IN ('league', 'cup')),
  ADD CONSTRAINT cup_has_no_tier CHECK (format = 'league' OR tier IS NULL);

-- Ler o elenco de uma equipe; a exclusão existente começa pelo atleta.
CREATE INDEX squad_member_team ON academy.squad_member (team_id);
