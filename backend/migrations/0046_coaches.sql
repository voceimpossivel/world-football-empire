-- ===== treinadores fictícios dos clubes =====

CREATE SCHEMA staff;
-- Um por clube, inclusive o de pessoa: enquanto há gente no comando, ele não decide nada. Universo antigo ganha os seus ao abrir o próximo dia, com o sorteio da fundação.
CREATE TABLE staff.coach (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL, club_id bigint NOT NULL UNIQUE,
  name text NOT NULL CHECK (name <> ''),
  style text NOT NULL CHECK (style IN ('balanced', 'possession', 'pressing', 'counter', 'wide')),
  reputation smallint NOT NULL CHECK (reputation BETWEEN 1 AND 100),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id)
);
CREATE INDEX coach_universe ON staff.coach (universe_id);

-- O que o treinador decidiu antes de cada partida e por quê. reasons: códigos e números; as parcelas somam as instruções finais.
CREATE TABLE staff.match_plan (
  match_id bigint NOT NULL REFERENCES matches.match, side smallint NOT NULL CHECK (side IN (0, 1)),
  coach_id bigint NOT NULL REFERENCES staff.coach,
  formation smallint NOT NULL CHECK (formation BETWEEN 0 AND 2),
  line smallint NOT NULL CHECK (line BETWEEN 0 AND 100), width smallint NOT NULL CHECK (width BETWEEN 0 AND 100), intensity smallint NOT NULL CHECK (intensity BETWEEN 0 AND 100),
  reasons jsonb NOT NULL CHECK (jsonb_typeof(reasons) = 'array' AND jsonb_array_length(reasons) > 0),
  PRIMARY KEY (match_id, side)
);
CREATE INDEX match_plan_coach ON staff.match_plan (coach_id);
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON staff.match_plan FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON staff.match_plan FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change();
CREATE FUNCTION staff.check_plan() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id JOIN clubs.team t ON t.id = CASE NEW.side WHEN 0 THEN f.home_team_id ELSE f.away_team_id END
      JOIN staff.coach c ON c.club_id = t.club_id WHERE m.id = NEW.match_id AND c.id = NEW.coach_id) THEN
    RAISE EXCEPTION 'coach % does not work for side % of match %', NEW.coach_id, NEW.side, NEW.match_id USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_plan BEFORE INSERT ON staff.match_plan FOR EACH ROW EXECUTE FUNCTION staff.check_plan();

-- Ordem sem pessoa: é do treinador da IA, declarada antes da partida. Nunca em clube de pessoa.
ALTER TABLE matches.command ALTER COLUMN user_id DROP NOT NULL;
CREATE FUNCTION matches.check_coach_order() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT c.control FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id JOIN clubs.team t ON t.id = CASE NEW.side WHEN 0 THEN f.home_team_id ELSE f.away_team_id END
      JOIN clubs.club c ON c.id = t.club_id WHERE m.id = NEW.match_id) IS DISTINCT FROM 'ai' THEN
    -- 40001: alguém assumiu o clube enquanto o dia abria. O relógio refaz a abertura e já o vê no comando.
    RAISE EXCEPTION 'side % of match % is run by a person', NEW.side, NEW.match_id USING ERRCODE = 'serialization_failure';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_coach_order BEFORE INSERT ON matches.command FOR EACH ROW WHEN (NEW.user_id IS NULL) EXECUTE FUNCTION matches.check_coach_order();
