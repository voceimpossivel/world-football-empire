-- ===== investimento na base e peneiras =====
-- Quanto o clube de uma pessoa gasta na base: de 1 a 5, sempre meses inteiros. Clube sem linha, como todo clube da IA, está no 2, o usual.
CREATE TABLE academy.investment (
  universe_id bigint NOT NULL, club_id bigint NOT NULL,
  starts_on date NOT NULL CHECK (extract(day FROM starts_on) = 1),
  level smallint NOT NULL CHECK (level BETWEEN 1 AND 5),
  PRIMARY KEY (club_id, starts_on),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id)
);
CREATE INDEX investment_universe ON academy.investment (universe_id);
-- O mês em curso já está sendo cobrado e já vale na evolução: só o futuro muda.
CREATE FUNCTION academy.protect_investment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' AND OLD.starts_on <= (SELECT current_day FROM world.universe WHERE id = OLD.universe_id)
     OR TG_OP = 'INSERT' AND NEW.starts_on <= (SELECT current_day FROM world.universe WHERE id = NEW.universe_id)
     OR TG_OP = 'UPDATE' AND (NEW.club_id, NEW.starts_on) <> (OLD.club_id, OLD.starts_on) THEN
    RAISE EXCEPTION 'academy investment only changes from next month on' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER protect_investment BEFORE INSERT OR UPDATE OR DELETE ON academy.investment FOR EACH ROW EXECUTE FUNCTION academy.protect_investment();

-- Peneira: garotos inventados, que só viram atletas do universo se o clube assina com eles.
CREATE TABLE academy.tryout (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL, club_id bigint NOT NULL,
  held_on date NOT NULL, closes_on date NOT NULL CHECK (closes_on >= held_on),
  focus text NOT NULL CHECK (focus IN ('any', 'goalkeeper', 'defence', 'midfield', 'attack')),
  cost_cents bigint NOT NULL CHECK (cost_cents > 0),
  UNIQUE (club_id, held_on), UNIQUE (universe_id, id),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id)
);
CREATE TABLE academy.tryout_candidate (
  tryout_id bigint NOT NULL, universe_id bigint NOT NULL,
  number smallint NOT NULL CHECK (number > 0),
  draft jsonb NOT NULL,
  level_low smallint NOT NULL, level_high smallint NOT NULL,
  potential_low smallint NOT NULL, potential_high smallint NOT NULL, confidence real NOT NULL CHECK (confidence > 0 AND confidence < 1),
  wage_cents_month bigint NOT NULL CHECK (wage_cents_month > 0),
  player_id bigint, signed_on date,
  PRIMARY KEY (tryout_id, number), UNIQUE (player_id),
  CHECK (level_low >= 1 AND level_high <= 100 AND level_low < level_high), CHECK (potential_low >= 1 AND potential_high <= 100 AND potential_low < potential_high),
  CHECK ((player_id IS NULL) = (signed_on IS NULL)),
  FOREIGN KEY (universe_id, tryout_id) REFERENCES academy.tryout (universe_id, id),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id)
);
COMMENT ON COLUMN academy.tryout_candidate.draft IS 'OCULTO: traz os atributos verdadeiros. A API mostra só as faixas que os observadores enxergaram.';
CREATE FUNCTION academy.sign_candidate_once() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.player_id IS NOT NULL OR to_jsonb(NEW) - 'player_id' - 'signed_on' <> to_jsonb(OLD) - 'player_id' - 'signed_on' THEN
    RAISE EXCEPTION 'a tryout candidate can only be signed, once' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sign_once BEFORE UPDATE ON academy.tryout_candidate FOR EACH ROW EXECUTE FUNCTION academy.sign_candidate_once();
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON academy.tryout FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();
CREATE TRIGGER no_delete BEFORE DELETE ON academy.tryout_candidate FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['academy.investment', 'academy.tryout', 'academy.tryout_candidate'] LOOP
    EXECUTE format('CREATE TRIGGER no_truncate BEFORE TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change()', t);
  END LOOP;
END $$;

INSERT INTO permissions.role_permission VALUES
  ('owner','academy.invest'),('sporting_director','academy.invest'),('finance_director','academy.invest'),
  ('owner','academy.scout'),('sporting_director','academy.scout'),('youth_coordinator','academy.scout');
