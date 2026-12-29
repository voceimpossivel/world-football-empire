-- ===== mesmo universo em toda parte =====
ALTER TABLE world.confederation ADD UNIQUE (universe_id, id);
ALTER TABLE world.country DROP CONSTRAINT country_confederation_id_fkey,
  ADD FOREIGN KEY (universe_id, confederation_id) REFERENCES world.confederation (universe_id, id);

-- ===== categoria da equipe = categoria da competição =====
ALTER TABLE clubs.team ADD UNIQUE (universe_id, id, category);
ALTER TABLE competitions.competition ADD UNIQUE (universe_id, id, category);
ALTER TABLE competitions.edition ADD COLUMN universe_id bigint, ADD COLUMN category text;
UPDATE competitions.edition e SET universe_id = c.universe_id, category = c.category FROM competitions.competition c WHERE c.id = e.competition_id;
ALTER TABLE competitions.edition ALTER COLUMN universe_id SET NOT NULL, ALTER COLUMN category SET NOT NULL,
  ADD FOREIGN KEY (universe_id, competition_id, category) REFERENCES competitions.competition (universe_id, id, category),
  ADD UNIQUE (universe_id, id, category);

-- Amistoso não tem edição nem categoria: um sub-20 pode enfrentar os reservas.
ALTER TABLE calendar.fixture ADD COLUMN category text;
UPDATE calendar.fixture f SET category = e.category FROM competitions.edition e WHERE e.id = f.edition_id;
ALTER TABLE calendar.fixture
  ADD CONSTRAINT category_iff_edition CHECK ((edition_id IS NULL) = (category IS NULL)),
  ADD FOREIGN KEY (universe_id, edition_id, category) REFERENCES competitions.edition (universe_id, id, category),
  ADD FOREIGN KEY (universe_id, home_team_id, category) REFERENCES clubs.team (universe_id, id, category),
  ADD FOREIGN KEY (universe_id, away_team_id, category) REFERENCES clubs.team (universe_id, id, category);

ALTER TABLE academy.squad_member ADD COLUMN universe_id bigint;
UPDATE academy.squad_member s SET universe_id = t.universe_id FROM clubs.team t WHERE t.id = s.team_id;
ALTER TABLE academy.squad_member ALTER COLUMN universe_id SET NOT NULL,
  ADD FOREIGN KEY (universe_id, team_id) REFERENCES clubs.team (universe_id, id),
  ADD FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id);

-- ===== partida =====
-- Quem pode ser escalado. Idade pelo ano de nascimento, regra comum nas categorias de base;
-- regulamentos com outra data de corte entram na etapa 08.
CREATE FUNCTION matches.check_lineup() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p record; f record;
BEGIN
  SELECT universe_id, gender, birth_date INTO STRICT p FROM players.player WHERE id = NEW.player_id;
  SELECT x.universe_id, x.world_day, c.gender, c.max_age, m.status INTO STRICT f
    FROM matches.match m JOIN calendar.fixture x ON x.id = m.fixture_id
    JOIN clubs.team t ON t.id = CASE NEW.side WHEN 0 THEN x.home_team_id ELSE x.away_team_id END
    JOIN clubs.team_category c ON c.code = t.category WHERE m.id = NEW.match_id;
  IF p.universe_id <> f.universe_id THEN RAISE EXCEPTION 'player % belongs to another universe', NEW.player_id USING ERRCODE = 'check_violation'; END IF;
  IF p.gender <> f.gender THEN RAISE EXCEPTION 'player % is not eligible for this category', NEW.player_id USING ERRCODE = 'check_violation'; END IF;
  IF extract(year FROM f.world_day) - extract(year FROM p.birth_date) > f.max_age THEN
    RAISE EXCEPTION 'player % is over the age limit of %', NEW.player_id, f.max_age USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER eligible BEFORE INSERT ON matches.lineup FOR EACH ROW EXECUTE FUNCTION matches.check_lineup();

-- Escalação, comandos e súmula só entram enquanto a partida está ao vivo.
CREATE FUNCTION matches.require_live() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM matches.match WHERE id = NEW.match_id AND status = 'live' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'match % is closed', NEW.match_id USING ERRCODE = 'integrity_constraint_violation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER live_only BEFORE INSERT ON matches.lineup FOR EACH ROW EXECUTE FUNCTION matches.require_live();
CREATE TRIGGER live_only BEFORE INSERT ON matches.command FOR EACH ROW EXECUTE FUNCTION matches.require_live();
CREATE TRIGGER live_only BEFORE INSERT ON matches.match_event FOR EACH ROW EXECUTE FUNCTION matches.require_live();

-- A configuração nunca muda; depois de encerrada, nada muda.
CREATE FUNCTION matches.protect_match() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.status <> 'live' THEN
    RAISE EXCEPTION 'match % is closed', OLD.id USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF (NEW.id, NEW.fixture_id, NEW.engine_rules_version, NEW.seed, NEW.half_seconds, NEW.max_substitutions, NEW.pitch_length_m, NEW.pitch_width_m, NEW.surface)
     IS DISTINCT FROM (OLD.id, OLD.fixture_id, OLD.engine_rules_version, OLD.seed, OLD.half_seconds, OLD.max_substitutions, OLD.pitch_length_m, OLD.pitch_width_m, OLD.surface) THEN
    RAISE EXCEPTION 'setup of match % is immutable', OLD.id USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER protect_match BEFORE UPDATE OR DELETE ON matches.match FOR EACH ROW EXECUTE FUNCTION matches.protect_match();

-- TRUNCATE não dispara gatilho de linha: fecha essa porta em toda tabela imutável.
DO $$ DECLARE t regclass; BEGIN
  FOR t IN SELECT tgrelid::regclass FROM pg_trigger WHERE tgname IN ('append_only', 'protect_match') LOOP
    EXECUTE format('CREATE TRIGGER no_truncate BEFORE TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change()', t);
  END LOOP;
END $$;
