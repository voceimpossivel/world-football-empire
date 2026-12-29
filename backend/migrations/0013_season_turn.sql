-- ===== virada de temporada =====
-- Uma linha por universo e temporada encerrada: é a chave que impede virar duas vezes.
CREATE TABLE world.season_turn (
  universe_id bigint NOT NULL REFERENCES world.universe,
  season int NOT NULL CHECK (season BETWEEN 1900 AND 9000),
  turned_on date NOT NULL, summary jsonb NOT NULL,
  PRIMARY KEY (universe_id, season),
  CHECK (turned_on = make_date(season, 12, 31))
);
CREATE FUNCTION world.check_season_turn() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.turned_on <> (SELECT current_day FROM world.universe WHERE id = NEW.universe_id) THEN
    RAISE EXCEPTION 'season % of universe % is not ending today', NEW.season, NEW.universe_id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ends_today BEFORE INSERT ON world.season_turn FOR EACH ROW EXECUTE FUNCTION world.check_season_turn();

-- O que cada clube decidiu na virada, por conta própria ou no lugar da pessoa que o controla. Uma decisão por clube e atleta.
CREATE TABLE contracts.season_decision (
  universe_id bigint NOT NULL, season int NOT NULL, club_id bigint NOT NULL, player_id bigint NOT NULL,
  decided_on date NOT NULL,
  -- De quem era a decisão: em 'human' o jogo decidiu no lugar da pessoa.
  control text NOT NULL CHECK (control IN ('human', 'ai')),
  kind text NOT NULL CHECK (kind IN ('renewed', 'not_renewed', 'released', 'promoted', 'signed', 'recruited', 'retired')),
  reason text NOT NULL CHECK (reason IN ('level', 'potential', 'position_need', 'payroll', 'squad_full', 'squad_limit', 'age_limit', 'minimum_squad',
    'no_human_decision', 'new_generation', 'career_end')),
  from_category text REFERENCES clubs.team_category, to_category text REFERENCES clubs.team_category,
  contract_until date, wage_cents_month bigint CHECK (wage_cents_month >= 0),  -- contrato novo, se houve
  cut_contract_until date,                                                     -- até quando ia o contrato encerrado antes do prazo
  PRIMARY KEY (universe_id, season, club_id, player_id),
  CHECK ((contract_until IS NULL) = (wage_cents_month IS NULL)),
  CHECK ((kind IN ('not_renewed', 'released', 'retired')) = (to_category IS NULL)),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id)
);
CREATE INDEX season_decision_club ON contracts.season_decision (club_id, season);

-- País e categoria que ficaram sem edição nova, e por quê.
CREATE TABLE competitions.season_hold (
  universe_id bigint NOT NULL, country_id bigint NOT NULL, category text NOT NULL REFERENCES clubs.team_category,
  season text NOT NULL,          -- a temporada que não foi criada
  waiting_season text NOT NULL,  -- a temporada que não terminou
  reason text NOT NULL CHECK (reason IN ('unfinished_editions')), open_editions int NOT NULL CHECK (open_editions > 0),
  held_on date NOT NULL,
  PRIMARY KEY (universe_id, country_id, category, season),
  FOREIGN KEY (universe_id, country_id) REFERENCES world.country (universe_id, id)
);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['world.season_turn', 'contracts.season_decision', 'competitions.season_hold'] LOOP
    EXECUTE format('CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION platform.forbid_change()', t);
    EXECUTE format('CREATE TRIGGER no_truncate BEFORE TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change()', t);
  END LOOP;
END $$;
