-- ===== classificação: regulamento versionado e imutável, à parte de rule_set (regras de campo) =====
CREATE FUNCTION competitions.valid_tiebreakers(t text[]) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT t <@ ARRAY['goal_difference','goals_for','wins','head_to_head'] AND cardinality(t) = (SELECT count(DISTINCT x) FROM unnest(t) x)
$$;
CREATE TABLE competitions.table_rule (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name text NOT NULL, version int NOT NULL CHECK (version > 0),
  points_win int NOT NULL CHECK (points_win BETWEEN 1 AND 10), points_draw int NOT NULL CHECK (points_draw >= 0 AND points_draw < points_win),
  -- Em ordem, depois dos pontos. O último critério é sempre o sorteio com a semente da edição.
  tiebreakers text[] NOT NULL CHECK (competitions.valid_tiebreakers(tiebreakers)),
  promotion_slots int NOT NULL CHECK (promotion_slots >= 0), relegation_slots int NOT NULL CHECK (relegation_slots >= 0),
  UNIQUE (name, version)
);

-- Acesso e queda precisam de uma única divisão por nível.
CREATE UNIQUE INDEX one_league_per_tier ON competitions.competition (universe_id, country_id, category, tier) WHERE format = 'league' AND tier IS NOT NULL;

-- ===== edição =====
ALTER TABLE competitions.edition
  ADD COLUMN state text NOT NULL DEFAULT 'scheduled' CHECK (state IN ('scheduled', 'running', 'finished')),
  ADD COLUMN table_rule_id bigint REFERENCES competitions.table_rule,  -- nulo em copa
  ADD COLUMN draw_seed bigint CHECK (draw_seed >= 0),
  ADD COLUMN entrants int CHECK (entrants >= 2),  -- preenchido quando os jogos são sorteados; daí em diante as inscrições estão fechadas
  ADD COLUMN champion_team_id bigint,
  ADD CONSTRAINT drawn_has_seed CHECK (entrants IS NULL OR draw_seed IS NOT NULL),
  ADD CONSTRAINT drawn_before_start CHECK (state = 'scheduled' OR entrants IS NOT NULL),
  ADD CONSTRAINT champion_iff_finished CHECK ((state = 'finished') = (champion_team_id IS NOT NULL));

CREATE TABLE competitions.entry (
  edition_id bigint NOT NULL, universe_id bigint NOT NULL, category text NOT NULL, team_id bigint NOT NULL,
  seed int NOT NULL CHECK (seed > 0),  -- ordem dos cabeças de chave: 1 é o mais forte
  league_season text,                  -- preenchido por gatilho: temporada, se for divisão nacional
  PRIMARY KEY (edition_id, team_id), UNIQUE (edition_id, seed),
  CONSTRAINT one_division_per_season UNIQUE (team_id, league_season),
  FOREIGN KEY (universe_id, edition_id, category) REFERENCES competitions.edition (universe_id, id, category),
  FOREIGN KEY (universe_id, team_id, category) REFERENCES clubs.team (universe_id, id, category)
);
-- Jogos de edição anteriores a esta migração: quem jogou estava inscrito.
INSERT INTO competitions.entry (edition_id, universe_id, category, team_id, seed)
  SELECT edition_id, universe_id, category, team_id, row_number() OVER (PARTITION BY edition_id ORDER BY team_id) FROM (
    SELECT edition_id, universe_id, category, home_team_id team_id FROM calendar.fixture WHERE edition_id IS NOT NULL
    UNION SELECT edition_id, universe_id, category, away_team_id FROM calendar.fixture WHERE edition_id IS NOT NULL) x;
ALTER TABLE competitions.edition ADD FOREIGN KEY (id, champion_team_id) REFERENCES competitions.entry (edition_id, team_id);

CREATE FUNCTION competitions.check_entry() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE e record; target bigint := CASE TG_OP WHEN 'DELETE' THEN OLD.edition_id ELSE NEW.edition_id END;
BEGIN
  IF TG_OP = 'UPDATE' THEN RAISE EXCEPTION 'entries are replaced, not changed' USING ERRCODE = 'integrity_constraint_violation'; END IF;
  -- O bloqueio impede inscrever enquanto outra transação sorteia os jogos.
  SELECT d.entrants, d.season, c.format, c.tier INTO e FROM competitions.edition d JOIN competitions.competition c ON c.id = d.competition_id WHERE d.id = target FOR SHARE OF d;
  IF e.entrants IS NOT NULL THEN RAISE EXCEPTION 'entries of edition % are closed', target USING ERRCODE = 'integrity_constraint_violation'; END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  NEW.league_season := CASE WHEN e.format = 'league' AND e.tier IS NOT NULL THEN e.season END;
  RETURN NEW;
END $$;
CREATE TRIGGER check_entry BEFORE INSERT OR UPDATE OR DELETE ON competitions.entry FOR EACH ROW EXECUTE FUNCTION competitions.check_entry();

CREATE FUNCTION competitions.protect_edition() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE n int; f text;
BEGIN
  IF OLD.state = 'finished' THEN RAISE EXCEPTION 'edition % is finished', OLD.id USING ERRCODE = 'integrity_constraint_violation'; END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF (NEW.id, NEW.universe_id, NEW.competition_id, NEW.category, NEW.season) IS DISTINCT FROM (OLD.id, OLD.universe_id, OLD.competition_id, OLD.category, OLD.season)
     OR (OLD.state = 'running' AND NEW.state = 'scheduled') THEN
    RAISE EXCEPTION 'edition % cannot change that way', OLD.id USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF OLD.entrants IS NOT NULL THEN
    IF (NEW.rule_set_id, NEW.table_rule_id, NEW.draw_seed, NEW.entrants) IS DISTINCT FROM (OLD.rule_set_id, OLD.table_rule_id, OLD.draw_seed, OLD.entrants) THEN
      RAISE EXCEPTION 'rules of edition % are fixed', OLD.id USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  ELSIF NEW.entrants IS NOT NULL THEN
    SELECT count(*) INTO n FROM competitions.entry WHERE edition_id = NEW.id;
    SELECT format INTO f FROM competitions.competition WHERE id = NEW.competition_id;
    IF n <> NEW.entrants OR (f = 'league') <> (NEW.table_rule_id IS NOT NULL) THEN
      RAISE EXCEPTION 'edition % is not ready to be drawn', NEW.id USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER protect_edition BEFORE UPDATE OR DELETE ON competitions.edition FOR EACH ROW EXECUTE FUNCTION competitions.protect_edition();

CREATE FUNCTION competitions.protect_competition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.universe_id, NEW.country_id, NEW.category, NEW.tier, NEW.format) IS DISTINCT FROM (OLD.universe_id, OLD.country_id, OLD.category, OLD.tier, OLD.format)
     AND EXISTS (SELECT 1 FROM competitions.edition WHERE competition_id = OLD.id) THEN
    RAISE EXCEPTION 'competition % already has editions', OLD.id USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER protect_competition BEFORE UPDATE ON competitions.competition FOR EACH ROW EXECUTE FUNCTION competitions.protect_competition();

-- ===== resultados =====
-- Cópia do placar oficial, trazida por evento. O lugar do jogo na tabela é a identidade: competitions não conhece calendar.
CREATE TABLE competitions.result (
  edition_id bigint NOT NULL REFERENCES competitions.edition,
  round int NOT NULL CHECK (round > 0), slot int NOT NULL CHECK (slot > 0), attempt int NOT NULL CHECK (attempt IN (1, 2)),
  home_team_id bigint NOT NULL, away_team_id bigint NOT NULL,
  home_score smallint NOT NULL CHECK (home_score >= 0), away_score smallint NOT NULL CHECK (away_score >= 0),
  PRIMARY KEY (edition_id, round, slot, attempt),
  -- Turno, returno e desempate invertem o mando: o mesmo mandante só recebe o mesmo rival uma vez por edição.
  UNIQUE (edition_id, home_team_id, away_team_id), CHECK (home_team_id <> away_team_id),
  FOREIGN KEY (edition_id, home_team_id) REFERENCES competitions.entry (edition_id, team_id),
  FOREIGN KEY (edition_id, away_team_id) REFERENCES competitions.entry (edition_id, team_id)
);
CREATE FUNCTION competitions.require_open() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM competitions.edition WHERE id = NEW.edition_id AND state = 'running' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'edition % is not running', NEW.edition_id USING ERRCODE = 'integrity_constraint_violation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER running_only BEFORE INSERT ON competitions.result FOR EACH ROW EXECUTE FUNCTION competitions.require_open();

-- Confrontos de copa. Sem visitante: folga na primeira fase.
CREATE TABLE competitions.tie (
  edition_id bigint NOT NULL REFERENCES competitions.edition, round int NOT NULL CHECK (round > 0), slot int NOT NULL CHECK (slot > 0),
  home_team_id bigint NOT NULL, away_team_id bigint, winner_team_id bigint,
  decided_by text CHECK (decided_by IN ('bye', 'match', 'replay', 'lot')),
  PRIMARY KEY (edition_id, round, slot),
  CHECK ((winner_team_id IS NULL) = (decided_by IS NULL)),
  CONSTRAINT winner_played CHECK (winner_team_id IS NULL OR winner_team_id = home_team_id OR (away_team_id IS NOT NULL AND winner_team_id = away_team_id)),
  CONSTRAINT bye_first_round CHECK ((away_team_id IS NULL) = (coalesce(decided_by, '') = 'bye') AND (away_team_id IS NOT NULL OR round = 1)),
  FOREIGN KEY (edition_id, home_team_id) REFERENCES competitions.entry (edition_id, team_id),
  FOREIGN KEY (edition_id, away_team_id) REFERENCES competitions.entry (edition_id, team_id)
);
CREATE FUNCTION competitions.protect_tie() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.winner_team_id IS NOT NULL
     OR (NEW.edition_id, NEW.round, NEW.slot, NEW.home_team_id, NEW.away_team_id) IS DISTINCT FROM (OLD.edition_id, OLD.round, OLD.slot, OLD.home_team_id, OLD.away_team_id) THEN
    RAISE EXCEPTION 'tie is settled' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER protect_tie BEFORE UPDATE OR DELETE ON competitions.tie FOR EACH ROW EXECUTE FUNCTION competitions.protect_tie();

-- Classificação final das ligas, congelada no encerramento.
CREATE TABLE competitions.final_standing (
  edition_id bigint NOT NULL REFERENCES competitions.edition, position int NOT NULL CHECK (position > 0), team_id bigint NOT NULL,
  played int NOT NULL, won int NOT NULL, drawn int NOT NULL, lost int NOT NULL, goals_for int NOT NULL, goals_against int NOT NULL, points int NOT NULL,
  by_lot boolean NOT NULL,  -- só o sorteio separou esta equipe de outra
  outcome text CHECK (outcome IN ('promoted', 'relegated')),
  PRIMARY KEY (edition_id, position), UNIQUE (edition_id, team_id), CHECK (played = won + drawn + lost),
  FOREIGN KEY (edition_id, team_id) REFERENCES competitions.entry (edition_id, team_id)
);

-- ===== calendário =====
ALTER TABLE calendar.fixture ADD COLUMN phase text CHECK (phase IN ('league', 'knockout')),
  ADD COLUMN round int CHECK (round > 0), ADD COLUMN slot int CHECK (slot > 0), ADD COLUMN attempt int CHECK (attempt IN (1, 2));
-- Um jogo por rodada: não há como saber a rodada verdadeira de jogos anteriores a esta migração.
UPDATE calendar.fixture f SET phase = 'league', round = x.n, slot = 1, attempt = 1
  FROM (SELECT id, row_number() OVER (PARTITION BY edition_id ORDER BY world_day, id) n FROM calendar.fixture WHERE edition_id IS NOT NULL) x WHERE x.id = f.id;
ALTER TABLE calendar.fixture
  ADD CONSTRAINT place_iff_edition CHECK (num_nonnulls(phase, round, slot, attempt) = CASE WHEN edition_id IS NULL THEN 0 ELSE 4 END),
  ADD UNIQUE (edition_id, round, slot, attempt), ADD UNIQUE (edition_id, home_team_id, away_team_id),
  ADD CONSTRAINT home_entered FOREIGN KEY (edition_id, home_team_id) REFERENCES competitions.entry (edition_id, team_id),
  ADD CONSTRAINT away_entered FOREIGN KEY (edition_id, away_team_id) REFERENCES competitions.entry (edition_id, team_id),
  ADD UNIQUE (id, world_day);

-- Janela da edição; as fases de copa são marcadas aos poucos.
CREATE TABLE calendar.edition_window (
  edition_id bigint PRIMARY KEY REFERENCES competitions.edition, first_day date NOT NULL, last_day date NOT NULL,
  min_rest_days int NOT NULL CHECK (min_rest_days BETWEEN 1 AND 30), rounds int NOT NULL CHECK (rounds > 0), CHECK (first_day <= last_day)
);

-- Uma equipe, um jogo por dia: a chave primária vale também entre transações simultâneas.
CREATE TABLE calendar.team_day (
  team_id bigint NOT NULL REFERENCES clubs.team, world_day date NOT NULL, fixture_id bigint NOT NULL,
  PRIMARY KEY (team_id, world_day), UNIQUE (fixture_id, team_id),
  FOREIGN KEY (fixture_id, world_day) REFERENCES calendar.fixture (id, world_day) ON UPDATE CASCADE ON DELETE CASCADE
);
CREATE FUNCTION calendar.book_teams() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Sempre na mesma ordem, para dois jogos cruzados não se travarem.
  INSERT INTO calendar.team_day VALUES (least(NEW.home_team_id, NEW.away_team_id), NEW.world_day, NEW.id);
  INSERT INTO calendar.team_day VALUES (greatest(NEW.home_team_id, NEW.away_team_id), NEW.world_day, NEW.id);
  RETURN NULL;
END $$;
CREATE TRIGGER book_teams AFTER INSERT ON calendar.fixture FOR EACH ROW EXECUTE FUNCTION calendar.book_teams();
INSERT INTO calendar.team_day SELECT home_team_id, world_day, id FROM calendar.fixture UNION ALL SELECT away_team_id, world_day, id FROM calendar.fixture;
CREATE FUNCTION calendar.only_by_fixture() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Profundidade 1: alguém escreveu direto na tabela, e não por meio do jogo.
  IF pg_trigger_depth() < 2 THEN RAISE EXCEPTION 'team_day follows calendar.fixture' USING ERRCODE = 'integrity_constraint_violation'; END IF;
  RETURN CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER only_by_fixture BEFORE INSERT OR UPDATE OR DELETE ON calendar.team_day FOR EACH ROW EXECUTE FUNCTION calendar.only_by_fixture();

-- Um jogo pode ser adiado, mas não trocar de equipes nem de lugar; com resultado, nada muda.
CREATE FUNCTION calendar.protect_fixture() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM competitions.result WHERE (edition_id, round, slot, attempt) = (OLD.edition_id, OLD.round, OLD.slot, OLD.attempt)) THEN
    RAISE EXCEPTION 'fixture % already has a result', OLD.id USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF to_jsonb(NEW) - 'world_day' IS DISTINCT FROM to_jsonb(OLD) - 'world_day' THEN
    RAISE EXCEPTION 'only the day of fixture % can change', OLD.id USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER protect_fixture BEFORE UPDATE OR DELETE ON calendar.fixture FOR EACH ROW EXECUTE FUNCTION calendar.protect_fixture();

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['competitions.table_rule', 'competitions.result', 'competitions.final_standing'] LOOP
    EXECUTE format('CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION platform.forbid_change()', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['competitions.table_rule', 'competitions.result', 'competitions.final_standing', 'competitions.tie', 'calendar.team_day'] LOOP
    EXECUTE format('CREATE TRIGGER no_truncate BEFORE TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change()', t);
  END LOOP;
END $$;
