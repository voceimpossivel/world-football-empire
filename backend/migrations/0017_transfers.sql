-- ===== mercado de transferências: só compra e venda definitivas, pagas à vista =====
CREATE SCHEMA transfers;

-- As janelas são dados do universo e valem todo ano, do dia opens ao dia closes, inclusive. Universo sem nenhuma linha não tem mercado:
-- é assim que os criados antes desta migração continuam como eram.
CREATE TABLE transfers.season_window (
  universe_id bigint NOT NULL REFERENCES world.universe,
  code text NOT NULL CHECK (code ~ '^[a-z_]{1,20}$'),
  opens text NOT NULL CHECK (opens ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'),
  closes text NOT NULL CHECK (closes ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'),
  PRIMARY KEY (universe_id, code),
  -- Em 31/12 a virada refaz contratos e elencos: nenhuma transferência pode valer a partir do dia seguinte a ela.
  CHECK (opens <= closes AND closes < '12-31')
);

-- Uma conversa entre dois clubes sobre um atleta. Aqui ficam os termos em discussão; cada passo fica em transfers.move, para sempre.
CREATE TABLE transfers.negotiation (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL, player_id bigint NOT NULL, seller_club_id bigint NOT NULL, buyer_club_id bigint NOT NULL,
  window_code text NOT NULL, opened_on date NOT NULL, expires_on date NOT NULL,
  to_category text NOT NULL REFERENCES clubs.team_category,
  fee_cents bigint NOT NULL CHECK (fee_cents > 0), wage_cents_month bigint NOT NULL CHECK (wage_cents_month > 0), contract_until date NOT NULL,
  state text NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'completed', 'rejected', 'withdrawn', 'expired', 'cancelled')),
  awaiting text CHECK (awaiting IN ('buyer', 'seller')),  -- de quem é a vez
  version int NOT NULL DEFAULT 1 CHECK (version > 0),
  closed_on date, close_reason text,
  CHECK (buyer_club_id <> seller_club_id), CHECK (expires_on >= opened_on), CHECK (closed_on >= opened_on),
  CONSTRAINT open_awaits CHECK ((state = 'open') = (awaiting IS NOT NULL) AND (state = 'open') = (closed_on IS NULL) AND (state = 'open') = (close_reason IS NULL)),
  -- A chave natural de uma negociação: um clube abre no máximo uma por atleta e dia.
  UNIQUE (player_id, buyer_club_id, opened_on), UNIQUE (universe_id, id),
  FOREIGN KEY (universe_id, window_code) REFERENCES transfers.season_window (universe_id, code),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id),
  FOREIGN KEY (universe_id, seller_club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, buyer_club_id) REFERENCES clubs.club (universe_id, id)
);
CREATE UNIQUE INDEX one_open_negotiation ON transfers.negotiation (player_id, buyer_club_id) WHERE state = 'open';
CREATE INDEX negotiation_open ON transfers.negotiation (universe_id) WHERE state = 'open';
CREATE INDEX negotiation_seller ON transfers.negotiation (seller_club_id, id);
CREATE INDEX negotiation_buyer ON transfers.negotiation (buyer_club_id, id);

CREATE TABLE transfers.move (
  negotiation_id bigint NOT NULL REFERENCES transfers.negotiation, seq int NOT NULL CHECK (seq > 0),
  made_on date NOT NULL,
  side text NOT NULL CHECK (side IN ('buyer', 'seller', 'player', 'system')),
  control text CHECK (control IN ('human', 'ai')),  -- quem decidiu pelo clube
  kind text NOT NULL CHECK (kind IN ('offer', 'counter', 'accept', 'reject', 'withdraw', 'expire', 'cancel')),
  -- Termos na mesa depois deste passo. Na recusa do atleta, wage_cents_month é o que ele aceitaria.
  fee_cents bigint NOT NULL CHECK (fee_cents > 0), wage_cents_month bigint NOT NULL CHECK (wage_cents_month > 0), contract_until date NOT NULL,
  reason text,
  PRIMARY KEY (negotiation_id, seq),
  CHECK ((control IS NOT NULL) = (side IN ('buyer', 'seller'))),
  CHECK ((kind IN ('reject', 'expire', 'cancel')) = (reason IS NOT NULL))
);

CREATE TABLE transfers.transfer (
  negotiation_id bigint PRIMARY KEY, universe_id bigint NOT NULL, player_id bigint NOT NULL,
  from_club_id bigint NOT NULL, to_club_id bigint NOT NULL,
  season int NOT NULL, window_code text NOT NULL,
  completed_on date NOT NULL,  -- o dinheiro muda de dono neste dia; o atleta, no seguinte
  fee_cents bigint NOT NULL CHECK (fee_cents > 0),
  from_category text NOT NULL REFERENCES clubs.team_category, to_category text NOT NULL REFERENCES clubs.team_category,
  old_wage_cents_month bigint NOT NULL, new_wage_cents_month bigint NOT NULL,
  old_contract_until date NOT NULL, new_contract_until date NOT NULL,
  sale_transaction_id bigint NOT NULL, purchase_transaction_id bigint NOT NULL,
  CHECK (from_club_id <> to_club_id), CHECK (season = extract(year FROM completed_on)),
  CONSTRAINT once_per_window UNIQUE (player_id, season, window_code),
  FOREIGN KEY (universe_id, negotiation_id) REFERENCES transfers.negotiation (universe_id, id),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id),
  FOREIGN KEY (universe_id, from_club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, to_club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (from_club_id, sale_transaction_id) REFERENCES finance.transaction (club_id, id),
  FOREIGN KEY (to_club_id, purchase_transaction_id) REFERENCES finance.transaction (club_id, id)
);
CREATE INDEX transfer_universe ON transfers.transfer (universe_id, completed_on);

-- O histórico de um universo importado chega pronto, na transação que cria os clubes dele: o que só se confere no dia não se aplica.
CREATE FUNCTION transfers.importing(target bigint) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM clubs.club WHERE id = target AND xmin = pg_current_xact_id()::xid)
$$;

-- Proteção de menores: ninguém com menos de 16 anos é negociado; com 16 ou 17, só entre clubes do mesmo país e com contrato de até três anos.
CREATE FUNCTION transfers.check_minor(athlete bigint, seller bigint, buyer bigint, day date, contract_until date) RETURNS void LANGUAGE plpgsql AS $$
DECLARE years int := (SELECT extract(year FROM age(day, birth_date)) FROM players.player WHERE id = athlete);
BEGIN
  IF years < 16 THEN RAISE EXCEPTION 'player % is under 16 and cannot be transferred', athlete USING ERRCODE = 'check_violation'; END IF;
  IF years < 18 AND ((SELECT count(DISTINCT country_id) FROM clubs.club WHERE id IN (seller, buyer)) > 1 OR contract_until > day + interval '3 years') THEN
    RAISE EXCEPTION 'player % is under 18: only domestic transfers, up to three years', athlete USING ERRCODE = 'check_violation';
  END IF;
END $$;

CREATE FUNCTION transfers.check_negotiation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE today date := (SELECT current_day FROM world.universe WHERE id = NEW.universe_id);
BEGIN
  IF transfers.importing(NEW.buyer_club_id) THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.state <> 'open' OR NEW.version <> 1 OR NEW.opened_on <> today THEN RAISE EXCEPTION 'a negotiation starts open and today' USING ERRCODE = 'check_violation'; END IF;
    IF NOT EXISTS (SELECT 1 FROM transfers.season_window WHERE universe_id = NEW.universe_id AND code = NEW.window_code AND to_char(NEW.opened_on, 'MM-DD') BETWEEN opens AND closes) THEN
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
CREATE TRIGGER check_negotiation BEFORE INSERT OR UPDATE ON transfers.negotiation FOR EACH ROW EXECUTE FUNCTION transfers.check_negotiation();

-- No fim da transação, a negociação e o seu histórico contam a mesma coisa: nada muda sem deixar passo, e nada se diz concluído sem transferência.
CREATE FUNCTION transfers.check_story() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE n bigint := CASE TG_TABLE_NAME WHEN 'negotiation' THEN (to_jsonb(NEW)->>'id')::bigint ELSE (to_jsonb(NEW)->>'negotiation_id')::bigint END; ok boolean;
BEGIN
  SELECT (SELECT count(*) = g.version AND max(m.seq) = g.version FROM transfers.move m WHERE m.negotiation_id = g.id)
     AND (g.state = 'completed') = EXISTS (SELECT 1 FROM transfers.transfer t WHERE t.negotiation_id = g.id) INTO ok
    FROM transfers.negotiation g WHERE g.id = n;
  IF ok IS NOT TRUE THEN RAISE EXCEPTION 'negotiation % does not match its history', n USING ERRCODE = 'check_violation'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER story AFTER INSERT OR UPDATE ON transfers.negotiation DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION transfers.check_story();
CREATE CONSTRAINT TRIGGER story AFTER INSERT ON transfers.move DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION transfers.check_story();

CREATE FUNCTION transfers.check_day() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF transfers.importing(NEW.to_club_id) THEN RETURN NEW; END IF;
  IF NEW.completed_on <> (SELECT current_day FROM world.universe WHERE id = NEW.universe_id) OR NOT EXISTS (
    SELECT 1 FROM transfers.season_window WHERE universe_id = NEW.universe_id AND code = NEW.window_code AND to_char(NEW.completed_on, 'MM-DD') BETWEEN opens AND closes) THEN
    RAISE EXCEPTION 'the transfer window is closed' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_day BEFORE INSERT ON transfers.transfer FOR EACH ROW EXECUTE FUNCTION transfers.check_day();

-- Transferência é tudo ou nada: termos combinados, contrato trocado, e o mesmo valor saindo de um caixa e entrando no outro.
CREATE FUNCTION transfers.check_transfer() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE start date := NEW.completed_on + 1; paid bigint; received bigint;
BEGIN
  PERFORM transfers.check_minor(NEW.player_id, NEW.from_club_id, NEW.to_club_id, NEW.completed_on, NEW.new_contract_until);
  IF NOT EXISTS (SELECT 1 FROM transfers.negotiation WHERE id = NEW.negotiation_id AND (player_id, seller_club_id, buyer_club_id, window_code, to_category, fee_cents, wage_cents_month, contract_until, closed_on)
     = (NEW.player_id, NEW.from_club_id, NEW.to_club_id, NEW.window_code, NEW.to_category, NEW.fee_cents, NEW.new_wage_cents_month, NEW.new_contract_until, NEW.completed_on)) THEN
    RAISE EXCEPTION 'transfer % does not follow its negotiation', NEW.negotiation_id USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM contracts.contract WHERE player_id = NEW.player_id AND club_id = NEW.to_club_id AND lower(period) = start)
     OR NOT EXISTS (SELECT 1 FROM contracts.contract WHERE player_id = NEW.player_id AND club_id = NEW.from_club_id AND upper(period) = start) THEN
    RAISE EXCEPTION 'transfer % did not swap the contracts', NEW.negotiation_id USING ERRCODE = 'check_violation';
  END IF;
  SELECT sum(e.amount_cents) INTO received FROM finance.entry e JOIN finance.account a ON a.id = e.account_id WHERE e.transaction_id = NEW.sale_transaction_id AND a.code = 'cash';
  SELECT sum(e.amount_cents) INTO paid FROM finance.entry e JOIN finance.account a ON a.id = e.account_id WHERE e.transaction_id = NEW.purchase_transaction_id AND a.code = 'cash';
  IF received IS DISTINCT FROM NEW.fee_cents OR paid IS DISTINCT FROM -NEW.fee_cents THEN
    RAISE EXCEPTION 'transfer %: money does not match on both sides', NEW.negotiation_id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER check_transfer AFTER INSERT ON transfers.transfer DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION transfers.check_transfer();

CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON transfers.move FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON transfers.transfer FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();
CREATE TRIGGER no_delete BEFORE DELETE ON transfers.negotiation FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['negotiation', 'move', 'transfer'] LOOP
    EXECUTE format('CREATE TRIGGER no_truncate BEFORE TRUNCATE ON transfers.%I FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change()', t);
  END LOOP;
END $$;

INSERT INTO permissions.role_permission VALUES
  ('owner','transfers.view'),('sporting_director','transfers.view'),('finance_director','transfers.view'),
  ('owner','transfers.negotiate'),('sporting_director','transfers.negotiate');
