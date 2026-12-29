-- Mata-mata: o que jogar se os 90 minutos, somados aos gols do jogo de ida, acabarem empatados (regras 4 do motor em diante).
ALTER TABLE matches.match
  ADD COLUMN extra_time boolean NOT NULL DEFAULT false,
  ADD COLUMN shootout boolean NOT NULL DEFAULT false,
  ADD COLUMN aggregate_home smallint NOT NULL DEFAULT 0 CHECK (aggregate_home >= 0),  -- gols na ida de quem é mandante neste jogo
  ADD COLUMN aggregate_away smallint NOT NULL DEFAULT 0 CHECK (aggregate_away >= 0),
  -- home_score e away_score somam a prorrogação; a disputa de pênaltis fica sempre à parte.
  ADD COLUMN home_regular_score smallint CHECK (home_regular_score >= 0),
  ADD COLUMN away_regular_score smallint CHECK (away_regular_score >= 0),
  ADD COLUMN home_penalties smallint CHECK (home_penalties >= 0),
  ADD COLUMN away_penalties smallint CHECK (away_penalties >= 0),
  ADD CONSTRAINT penalties_have_winner CHECK (num_nonnulls(home_penalties, away_penalties) IN (0, 2) AND home_penalties IS DISTINCT FROM away_penalties OR home_penalties IS NULL AND away_penalties IS NULL);
CREATE OR REPLACE FUNCTION matches.protect_match() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.status <> 'live' THEN
    RAISE EXCEPTION 'match % is closed', OLD.id USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF (NEW.id, NEW.fixture_id, NEW.engine_rules_version, NEW.seed, NEW.half_seconds, NEW.max_substitutions, NEW.pitch_length_m, NEW.pitch_width_m, NEW.surface, NEW.crowd, NEW.var, NEW.extra_time, NEW.shootout, NEW.aggregate_home, NEW.aggregate_away)
     IS DISTINCT FROM (OLD.id, OLD.fixture_id, OLD.engine_rules_version, OLD.seed, OLD.half_seconds, OLD.max_substitutions, OLD.pitch_length_m, OLD.pitch_width_m, OLD.surface, OLD.crowd, OLD.var, OLD.extra_time, OLD.shootout, OLD.aggregate_home, OLD.aggregate_away) THEN
    RAISE EXCEPTION 'setup of match % is immutable', OLD.id USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END $$;
