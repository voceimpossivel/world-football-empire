-- Torneios em fases: grupos e mata-mata encadeados, com clubes entrando em fases diferentes e vagas que um torneio dá a outro.
-- O regulamento é um documento versionado e imutável; quem o interpreta é competitions/tournament.ts.
ALTER TABLE competitions.competition DROP CONSTRAINT competition_format_check, ADD CONSTRAINT competition_format_check CHECK (format IN ('league', 'cup', 'staged'));

CREATE TABLE competitions.regulation (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name text NOT NULL, version int NOT NULL CHECK (version > 0),
  body json NOT NULL,  -- json e não jsonb: a ordem dos caminhos de entrada, do mais forte ao mais fraco, faz parte da regra
  UNIQUE (name, version)
);
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON competitions.regulation FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON competitions.regulation FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change();

-- entrants de torneio em fases é o total de lugares: parte dos inscritos pode chegar depois, de outro torneio.
ALTER TABLE competitions.edition ADD COLUMN regulation_id bigint REFERENCES competitions.regulation;
-- País e região ficam como eram na inscrição: os sorteios dependem deles.
ALTER TABLE competitions.entry ADD COLUMN pool text, ADD COLUMN country text, ADD COLUMN region text, ADD CONSTRAINT pool_has_country CHECK ((pool IS NULL) = (country IS NULL));

CREATE OR REPLACE FUNCTION competitions.check_entry() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE e record; places int; target bigint := CASE TG_OP WHEN 'DELETE' THEN OLD.edition_id ELSE NEW.edition_id END;
BEGIN
  IF TG_OP = 'UPDATE' THEN RAISE EXCEPTION 'entries are replaced, not changed' USING ERRCODE = 'integrity_constraint_violation'; END IF;
  -- O bloqueio impede inscrever enquanto outra transação sorteia os jogos.
  SELECT d.entrants, d.season, d.state, c.format, c.tier, r.body INTO e FROM competitions.edition d JOIN competitions.competition c ON c.id = d.competition_id
    LEFT JOIN competitions.regulation r ON r.id = d.regulation_id WHERE d.id = target FOR SHARE OF d;
  IF e.entrants IS NOT NULL AND (e.format <> 'staged' OR TG_OP = 'DELETE' OR e.state = 'finished') THEN
    RAISE EXCEPTION 'entries of edition % are closed', target USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF (e.format = 'staged') <> (NEW.pool IS NOT NULL) THEN RAISE EXCEPTION 'pool belongs to staged competitions' USING ERRCODE = 'integrity_constraint_violation'; END IF;
  IF NEW.pool IS NOT NULL THEN
    places := (e.body->'pools'->>NEW.pool)::int;
    IF places IS NULL OR (SELECT count(*) FROM competitions.entry WHERE edition_id = target AND pool = NEW.pool) >= places THEN
      RAISE EXCEPTION 'no place left in pool % of edition %', NEW.pool, target USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  END IF;
  NEW.league_season := CASE WHEN e.format = 'league' AND e.tier IS NOT NULL THEN e.season END;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION competitions.protect_edition() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE n int; f text;
BEGIN
  IF OLD.state = 'finished' THEN RAISE EXCEPTION 'edition % is finished', OLD.id USING ERRCODE = 'integrity_constraint_violation'; END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF (NEW.id, NEW.universe_id, NEW.competition_id, NEW.category, NEW.season) IS DISTINCT FROM (OLD.id, OLD.universe_id, OLD.competition_id, OLD.category, OLD.season)
     OR (OLD.state = 'running' AND NEW.state = 'scheduled') THEN
    RAISE EXCEPTION 'edition % cannot change that way', OLD.id USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF OLD.entrants IS NOT NULL THEN
    IF (NEW.rule_set_id, NEW.table_rule_id, NEW.regulation_id, NEW.draw_seed, NEW.entrants) IS DISTINCT FROM (OLD.rule_set_id, OLD.table_rule_id, OLD.regulation_id, OLD.draw_seed, OLD.entrants) THEN
      RAISE EXCEPTION 'rules of edition % are fixed', OLD.id USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  ELSIF NEW.entrants IS NOT NULL THEN
    SELECT count(*) INTO n FROM competitions.entry WHERE edition_id = NEW.id;
    SELECT format INTO f FROM competitions.competition WHERE id = NEW.competition_id;
    IF (CASE f WHEN 'staged' THEN n > NEW.entrants ELSE n <> NEW.entrants END) OR (f = 'league') <> (NEW.table_rule_id IS NOT NULL) OR (f = 'staged') <> (NEW.regulation_id IS NOT NULL) THEN
      RAISE EXCEPTION 'edition % is not ready to be drawn', NEW.id USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- Em fases, os mesmos dois clubes podem se reencontrar em outra fase. Dentro de uma fase, continua um mando para cada lado.
ALTER TABLE competitions.result ADD COLUMN stage text, ADD COLUMN home_penalties smallint CHECK (home_penalties >= 0), ADD COLUMN away_penalties smallint CHECK (away_penalties >= 0),
  ADD CONSTRAINT shootout_has_winner CHECK (num_nonnulls(home_penalties, away_penalties) IN (0, 2) AND home_penalties IS DISTINCT FROM away_penalties OR num_nonnulls(home_penalties, away_penalties) = 0),
  DROP CONSTRAINT result_edition_id_home_team_id_away_team_id_key;
CREATE UNIQUE INDEX one_home_game ON competitions.result (edition_id, home_team_id, away_team_id) WHERE stage IS NULL;
CREATE UNIQUE INDEX one_home_game_per_stage ON competitions.result (edition_id, stage, home_team_id, away_team_id) WHERE stage IS NOT NULL;
ALTER TABLE calendar.fixture ADD COLUMN stage text, ADD CONSTRAINT stage_needs_edition CHECK (stage IS NULL OR edition_id IS NOT NULL),
  DROP CONSTRAINT fixture_edition_id_home_team_id_away_team_id_key;
CREATE UNIQUE INDEX one_home_game ON calendar.fixture (edition_id, home_team_id, away_team_id) WHERE stage IS NULL;
CREATE UNIQUE INDEX one_home_game_per_stage ON calendar.fixture (edition_id, stage, home_team_id, away_team_id) WHERE stage IS NOT NULL;

ALTER TABLE competitions.tie DROP CONSTRAINT tie_decided_by_check,
  ADD CONSTRAINT tie_decided_by_check CHECK (decided_by IN ('bye', 'match', 'replay', 'lot', 'aggregate', 'away_goals', 'merit', 'penalties'));

-- O que o torneio decidiu além do campeão: acesso, queda, vaga em outro torneio.
CREATE TABLE competitions.award (
  edition_id bigint NOT NULL REFERENCES competitions.edition, award text NOT NULL, place int NOT NULL CHECK (place > 0), team_id bigint NOT NULL,
  PRIMARY KEY (edition_id, award, place), UNIQUE (edition_id, award, team_id),
  FOREIGN KEY (edition_id, team_id) REFERENCES competitions.entry (edition_id, team_id)
);
-- A vaga de um torneio preenche um caminho de entrada de outro, assim que é decidida.
CREATE TABLE competitions.feed (
  edition_id bigint NOT NULL REFERENCES competitions.edition, award text NOT NULL, to_edition_id bigint NOT NULL REFERENCES competitions.edition, pool text NOT NULL,
  PRIMARY KEY (edition_id, award), UNIQUE (to_edition_id, pool), CHECK (edition_id <> to_edition_id)
);
-- Dia ideal de cada data de uma fase, na ordem dos jogos: as rodadas do grupo, ou a ida e a volta.
CREATE TABLE calendar.stage_days (
  edition_id bigint NOT NULL REFERENCES calendar.edition_window, stage text NOT NULL, days date[] NOT NULL CHECK (cardinality(days) > 0 AND array_position(days, NULL) IS NULL),
  PRIMARY KEY (edition_id, stage)
);
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['competitions.award', 'competitions.feed', 'calendar.stage_days'] LOOP
    EXECUTE format('CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION platform.forbid_change()', t);
    EXECUTE format('CREATE TRIGGER no_truncate BEFORE TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change()', t);
  END LOOP;
END $$;
