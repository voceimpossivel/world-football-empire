-- ===== janelas de transferência por país =====
-- Quem inscreve o atleta é a federação do clube que contrata: vale a janela do país dele. País sem linha aqui segue a janela do universo,
-- como todos os mundos criados antes desta migração.
CREATE TABLE transfers.country_window (
  universe_id bigint NOT NULL, country_id bigint NOT NULL, code text NOT NULL,
  opens text NOT NULL CHECK (opens ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'),
  closes text NOT NULL CHECK (closes ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'),
  PRIMARY KEY (universe_id, country_id, code),
  FOREIGN KEY (universe_id, code) REFERENCES transfers.season_window (universe_id, code),
  FOREIGN KEY (universe_id, country_id) REFERENCES world.country (universe_id, id),
  CHECK (opens <= closes AND closes < '12-31')
);

-- code nulo: qualquer janela.
CREATE FUNCTION transfers.window_open(universe bigint, buyer bigint, wanted text, day date) RETURNS boolean LANGUAGE sql STABLE AS $$
  WITH own AS (SELECT w.code, w.opens, w.closes FROM transfers.country_window w JOIN clubs.club c ON c.universe_id = w.universe_id AND c.country_id = w.country_id WHERE w.universe_id = universe AND c.id = buyer),
       used AS (SELECT * FROM own UNION ALL SELECT s.code, s.opens, s.closes FROM transfers.season_window s WHERE s.universe_id = universe AND NOT EXISTS (SELECT 1 FROM own))
  SELECT EXISTS (SELECT 1 FROM used WHERE (wanted IS NULL OR code = wanted) AND to_char(day, 'MM-DD') BETWEEN opens AND closes)
$$;

CREATE OR REPLACE FUNCTION transfers.check_negotiation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE today date := (SELECT current_day FROM world.universe WHERE id = NEW.universe_id);
BEGIN
  IF transfers.importing(NEW.buyer_club_id) THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.state <> 'open' OR NEW.version <> 1 OR NEW.opened_on <> today THEN RAISE EXCEPTION 'a negotiation starts open and today' USING ERRCODE = 'check_violation'; END IF;
    IF NOT transfers.window_open(NEW.universe_id, NEW.buyer_club_id, NEW.window_code, NEW.opened_on) THEN
      RAISE EXCEPTION 'the transfer window is closed' USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    IF OLD.state <> 'open' THEN RAISE EXCEPTION 'negotiation % is closed', OLD.id USING ERRCODE = 'integrity_constraint_violation'; END IF;
    IF NEW.version <> OLD.version + 1 OR (NEW.id, NEW.universe_id, NEW.player_id, NEW.seller_club_id, NEW.buyer_club_id, NEW.window_code, NEW.opened_on, NEW.expires_on, NEW.to_category)
       IS DISTINCT FROM (OLD.id, OLD.universe_id, OLD.player_id, OLD.seller_club_id, OLD.buyer_club_id, OLD.window_code, OLD.opened_on, OLD.expires_on, OLD.to_category) THEN
      RAISE EXCEPTION 'negotiation % cannot change that way', OLD.id USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  END IF;
  IF NEW.state = 'open' THEN PERFORM transfers.check_minor(NEW.player_id, NEW.seller_club_id, NEW.buyer_club_id, today, NEW.contract_until); END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION transfers.check_day() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF transfers.importing(NEW.to_club_id) THEN RETURN NEW; END IF;
  IF NEW.completed_on <> (SELECT current_day FROM world.universe WHERE id = NEW.universe_id) OR NOT transfers.window_open(NEW.universe_id, NEW.to_club_id, NEW.window_code, NEW.completed_on) THEN
    RAISE EXCEPTION 'the transfer window is closed' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION transfers.check_free_agent() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT clubs.created_now(NEW.club_id) AND NOT transfers.window_open(NEW.universe_id, NEW.club_id, NULL, NEW.made_on) THEN
    RAISE EXCEPTION 'the transfer window is closed' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
