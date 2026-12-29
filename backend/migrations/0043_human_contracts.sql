-- ===== contratos decididos por uma pessoa =====
-- Uma proposta de contrato a um atleta e a resposta dele, no mesmo ato: renovação com quem já é do clube, ou contratação de quem está livre.
-- No máximo três por atleta, clube, tipo e mês: perguntar até descobrir o limite do atleta não é negociar.
CREATE TABLE contracts.offer (
  universe_id bigint NOT NULL, club_id bigint NOT NULL, player_id bigint NOT NULL,
  kind text NOT NULL CHECK (kind IN ('renewal', 'free_agent')),
  made_on date NOT NULL,
  month int NOT NULL CHECK (month = extract(year FROM made_on) * 100 + extract(month FROM made_on)),  -- AAAAMM
  attempt smallint NOT NULL CONSTRAINT attempts_per_month CHECK (attempt BETWEEN 1 AND 3),
  contract_id bigint REFERENCES contracts.contract,  -- o contrato em vigor que a renovação substitui
  category text NOT NULL REFERENCES clubs.team_category,
  old_wage_cents_month bigint NOT NULL CHECK (old_wage_cents_month >= 0),
  wage_cents_month bigint NOT NULL CHECK (wage_cents_month > 0), contract_until date NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('accepted', 'refused')),
  reason text CHECK (reason IN ('wage', 'length', 'club_level', 'long_contract')),
  -- O que ele aceitaria. Nulos em long_contract: por ora, nada.
  asked_wage_cents_month bigint CHECK (asked_wage_cents_month > 0), asked_until date,
  PRIMARY KEY (club_id, player_id, kind, month, attempt),
  CHECK ((kind = 'renewal') = (contract_id IS NOT NULL)), CHECK (contract_until > made_on + 1),
  CHECK ((outcome = 'refused') = (reason IS NOT NULL)),
  CHECK ((asked_wage_cents_month IS NOT NULL) = (outcome = 'refused' AND reason <> 'long_contract') AND (asked_wage_cents_month IS NULL) = (asked_until IS NULL)),
  -- Em 31/12 a virada refaz os contratos: nada decidido por uma pessoa pode valer a partir do dia seguinte a ela.
  CONSTRAINT offer_before_turn CHECK (NOT (extract(month FROM made_on) = 12 AND extract(day FROM made_on) = 31)),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id)
);
CREATE UNIQUE INDEX one_renewal_per_contract ON contracts.offer (contract_id) WHERE outcome = 'accepted';
CREATE INDEX offer_universe ON contracts.offer (universe_id, made_on);

-- Dispensa: o contrato acaba no fim do dia e a multa sai do caixa no mesmo ato.
CREATE TABLE contracts.release (
  contract_id bigint PRIMARY KEY REFERENCES contracts.contract,
  universe_id bigint NOT NULL, club_id bigint NOT NULL, player_id bigint NOT NULL,
  released_on date NOT NULL, category text NOT NULL REFERENCES clubs.team_category,
  wage_cents_month bigint NOT NULL CHECK (wage_cents_month >= 0), contract_until date NOT NULL,  -- o prazo original
  injured boolean NOT NULL,
  severance_cents bigint NOT NULL CHECK (severance_cents > 0),
  transaction_id bigint NOT NULL,
  CHECK (contract_until > released_on + 1),
  CONSTRAINT release_before_turn CHECK (NOT (extract(month FROM released_on) = 12 AND extract(day FROM released_on) = 31)),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id),
  FOREIGN KEY (club_id, transaction_id) REFERENCES finance.transaction (club_id, id)
);
CREATE INDEX release_player ON contracts.release (player_id, released_on);
CREATE INDEX release_universe ON contracts.release (universe_id, released_on);

-- O histórico de um universo importado chega pronto, na transação que cria os clubes dele: o que só se confere no dia não se aplica.
CREATE FUNCTION contracts.check_offer() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE years int; abroad boolean;
BEGIN
  IF clubs.created_now(NEW.club_id) THEN RETURN NEW; END IF;
  IF NEW.made_on <> (SELECT current_day FROM world.universe WHERE id = NEW.universe_id) THEN RAISE EXCEPTION 'an offer is made today' USING ERRCODE = 'check_violation'; END IF;
  IF NEW.outcome = 'refused' THEN RETURN NEW; END IF;
  SELECT extract(year FROM age(NEW.made_on, p.birth_date)), p.country_id <> c.country_id INTO years, abroad FROM players.player p, clubs.club c WHERE p.id = NEW.player_id AND c.id = NEW.club_id;
  IF years < 18 AND NEW.contract_until > NEW.made_on + interval '3 years' THEN RAISE EXCEPTION 'player % is under 18: up to three years', NEW.player_id USING ERRCODE = 'check_violation'; END IF;
  IF NEW.kind = 'free_agent' THEN
    IF years < 16 OR (years < 18 AND abroad) THEN RAISE EXCEPTION 'player % is a minor and cannot be signed', NEW.player_id USING ERRCODE = 'check_violation'; END IF;
    IF EXISTS (SELECT 1 FROM finance.recovery WHERE club_id = NEW.club_id AND ended_on IS NULL) THEN
      RAISE EXCEPTION 'club % is under a debt agreement and cannot sign', NEW.club_id USING ERRCODE = 'check_violation';
    END IF;
    -- Dispensado nesta temporada só volta ao mercado na virada, onde todos os clubes o disputam: dispensa combinada não é transferência barata.
    IF EXISTS (SELECT 1 FROM contracts.release r WHERE r.player_id = NEW.player_id AND extract(year FROM r.released_on) = extract(year FROM NEW.made_on)) THEN
      RAISE EXCEPTION 'player % was released this season', NEW.player_id USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_offer BEFORE INSERT ON contracts.offer FOR EACH ROW EXECUTE FUNCTION contracts.check_offer();

-- A regra da janela é do mercado: livre também só assina com ela aberta.
CREATE FUNCTION transfers.check_free_agent() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT clubs.created_now(NEW.club_id) AND NOT EXISTS (
    SELECT 1 FROM transfers.season_window WHERE universe_id = NEW.universe_id AND to_char(NEW.made_on, 'MM-DD') BETWEEN opens AND closes) THEN
    RAISE EXCEPTION 'the transfer window is closed' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_window BEFORE INSERT ON contracts.offer FOR EACH ROW WHEN (NEW.kind = 'free_agent') EXECUTE FUNCTION transfers.check_free_agent();

-- No fim da transação, o que foi aceito está no contrato, e o contrato anterior acabou na véspera.
CREATE FUNCTION contracts.offer_is_kept() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM contracts.contract WHERE player_id = NEW.player_id AND club_id = NEW.club_id AND lower(period) = NEW.made_on + 1 AND wage_cents_month = NEW.wage_cents_month)
     OR (NEW.kind = 'renewal' AND NOT EXISTS (SELECT 1 FROM contracts.contract WHERE id = NEW.contract_id AND player_id = NEW.player_id AND club_id = NEW.club_id AND upper(period) = NEW.made_on + 1)) THEN
    RAISE EXCEPTION 'offer to player % did not become a contract', NEW.player_id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER offer_is_kept AFTER INSERT ON contracts.offer DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.outcome = 'accepted') EXECUTE FUNCTION contracts.offer_is_kept();

CREATE FUNCTION contracts.check_release() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT clubs.created_now(NEW.club_id) AND NEW.released_on <> (SELECT current_day FROM world.universe WHERE id = NEW.universe_id) THEN
    RAISE EXCEPTION 'a release happens today' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_release BEFORE INSERT ON contracts.release FOR EACH ROW EXECUTE FUNCTION contracts.check_release();
CREATE FUNCTION contracts.release_is_paid() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM contracts.contract WHERE id = NEW.contract_id AND player_id = NEW.player_id AND club_id = NEW.club_id AND upper(period) = NEW.released_on + 1) THEN
    RAISE EXCEPTION 'release of player % did not end the contract', NEW.player_id USING ERRCODE = 'check_violation';
  END IF;
  IF (SELECT sum(e.amount_cents) FROM finance.entry e JOIN finance.account a ON a.id = e.account_id WHERE e.transaction_id = NEW.transaction_id AND a.code = 'cash') IS DISTINCT FROM -NEW.severance_cents THEN
    RAISE EXCEPTION 'release of player % was not paid', NEW.player_id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER release_is_paid AFTER INSERT ON contracts.release DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION contracts.release_is_paid();

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['contracts.offer', 'contracts.release'] LOOP
    EXECUTE format('CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION platform.forbid_change()', t);
    EXECUTE format('CREATE TRIGGER no_truncate BEFORE TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change()', t);
  END LOOP;
END $$;

-- contracts.view já existe (proprietário, diretor esportivo, diretor financeiro). *_youth: só entre equipes de base.
INSERT INTO permissions.role_permission VALUES
  ('owner','contracts.manage'),('sporting_director','contracts.manage'),
  ('owner','squad.move'),('sporting_director','squad.move'),('youth_coordinator','squad.move_youth');
