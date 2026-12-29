-- ===== reputação que muda =====
-- Uma linha por clube e temporada encerrada, em centésimos de ponto, com a origem de cada parte. O que o clube mostra é o ponto cheio.
CREATE TABLE clubs.reputation_change (
  universe_id bigint NOT NULL, club_id bigint NOT NULL,
  season int NOT NULL CHECK (season BETWEEN 1900 AND 9000),  -- a que terminou; o valor novo vale a partir do dia seguinte
  before int NOT NULL CHECK (before BETWEEN 50 AND 10049), after int NOT NULL CHECK (after BETWEEN 50 AND 10049),
  -- Liga profissional do ano; nulos para quem não terminou nenhuma. expected é o lugar que a reputação sugeria.
  tier smallint, position smallint CHECK (position > 0), expected smallint CHECK (expected > 0),
  performance int NOT NULL, titles int NOT NULL CHECK (titles >= 0), division int NOT NULL, finance int NOT NULL CHECK (finance <= 0),
  adjustment int NOT NULL,  -- o que manteve a média e a dispersão do país
  PRIMARY KEY (club_id, season),
  CONSTRAINT parts_explain_change CHECK (after = before + performance + titles + division + finance + adjustment),
  CONSTRAINT league_known CHECK ((position IS NULL) = (expected IS NULL) AND (position IS NULL) = (tier IS NULL)),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id)
);
CREATE INDEX reputation_change_universe ON clubs.reputation_change (universe_id, season);
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON clubs.reputation_change FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON clubs.reputation_change FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change();

-- O histórico de um universo importado chega pronto, na transação que cria os clubes dele: o que só se confere no dia não se aplica.
CREATE FUNCTION clubs.created_now(target bigint) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM clubs.club WHERE id = target AND xmin = pg_current_xact_id()::xid)
$$;
-- A linha entra no último dia da temporada e continua de onde o clube estava.
CREATE FUNCTION clubs.check_reputation_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF clubs.created_now(NEW.club_id) THEN RETURN NEW; END IF;
  IF (SELECT current_day FROM world.universe WHERE id = NEW.universe_id) <> make_date(NEW.season, 12, 31) THEN
    RAISE EXCEPTION 'season % is not ending today', NEW.season USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.before <> coalesce((SELECT r.after FROM clubs.reputation_change r WHERE r.club_id = NEW.club_id ORDER BY r.season DESC LIMIT 1), (SELECT reputation * 100 FROM clubs.club WHERE id = NEW.club_id)) THEN
    RAISE EXCEPTION 'reputation of club % does not continue its history', NEW.club_id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_change BEFORE INSERT ON clubs.reputation_change FOR EACH ROW EXECUTE FUNCTION clubs.check_reputation_change();
-- No fim da transação, o que o clube mostra é a última linha do histórico. Sem histórico, vale o valor de nascença, que ninguém muda à mão.
CREATE FUNCTION clubs.reputation_follows_history() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target bigint := coalesce((to_jsonb(NEW)->>'club_id')::bigint, (to_jsonb(NEW)->>'id')::bigint);
BEGIN
  IF TG_OP = 'UPDATE' AND to_jsonb(NEW)->'reputation' IS NOT DISTINCT FROM to_jsonb(OLD)->'reputation' THEN RETURN NULL; END IF;
  IF (SELECT reputation FROM clubs.club WHERE id = target) IS DISTINCT FROM (SELECT (after + 50) / 100 FROM clubs.reputation_change WHERE club_id = target ORDER BY season DESC LIMIT 1) THEN
    RAISE EXCEPTION 'reputation of club % follows clubs.reputation_change', target USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER reputation_follows_history AFTER INSERT ON clubs.reputation_change DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION clubs.reputation_follows_history();
CREATE CONSTRAINT TRIGGER reputation_follows_history AFTER UPDATE ON clubs.club DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION clubs.reputation_follows_history();

-- ===== acordo de dívida =====
-- Plano de recuperação de um clube em aperto prolongado: empréstimos e contas em atraso viram uma dívida só, em parcelas e com juros menores.
-- O dinheiro só anda pelo razão: a dívida renegociada mora na conta settlement, e o desconto dos credores, na conta debt_relief.
CREATE TABLE finance.recovery (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  club_id bigint NOT NULL REFERENCES clubs.club,
  distress_since date NOT NULL, since date NOT NULL,
  loans_cents bigint NOT NULL CHECK (loans_cents >= 0), arrears_cents bigint NOT NULL CHECK (arrears_cents > 0),
  discount_cents bigint NOT NULL CHECK (discount_cents >= 0), total_cents bigint NOT NULL CHECK (total_cents > 0),
  -- Regras do dia do acordo, que valem até o fim dele: carência só com juros e, depois, parcelas mensais iguais.
  grace_months int NOT NULL CHECK (grace_months >= 0), months int NOT NULL CHECK (months > 0), interest_bp int NOT NULL CHECK (interest_bp >= 0),
  due_on date NOT NULL,
  ended_on date CHECK (ended_on > since), outcome text CHECK (outcome IN ('completed', 'broken')),
  returned_cents bigint CHECK (returned_cents >= 0),  -- o que voltou a ser conta em atraso
  transaction_id bigint NOT NULL,
  CHECK (total_cents = loans_cents + arrears_cents - discount_cents),
  CONSTRAINT discount_only_on_arrears CHECK (discount_cents <= arrears_cents),
  CONSTRAINT after_six_months CHECK (since >= (distress_since + interval '6 months')::date),
  CHECK ((ended_on IS NULL) = (outcome IS NULL) AND (ended_on IS NULL) = (returned_cents IS NULL)),
  CHECK ((outcome = 'broken') = (returned_cents > 0)),
  FOREIGN KEY (club_id, transaction_id) REFERENCES finance.transaction (club_id, id)
);
CREATE UNIQUE INDEX one_open_recovery ON finance.recovery (club_id) WHERE ended_on IS NULL;
CREATE INDEX recovery_club ON finance.recovery (club_id, since);

CREATE FUNCTION finance.check_recovery() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.ended_on IS NOT NULL OR NEW.ended_on IS NULL OR to_jsonb(NEW) - '{ended_on,outcome,returned_cents}'::text[] <> to_jsonb(OLD) - '{ended_on,outcome,returned_cents}'::text[] THEN
      RAISE EXCEPTION 'recovery % can only end, once', OLD.id USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
  END IF;
  -- Quem já teve desconto não ganha outro tão cedo, seja o clube de quem for.
  IF NEW.discount_cents > 0 AND EXISTS (SELECT 1 FROM finance.recovery WHERE club_id = NEW.club_id AND discount_cents > 0 
      AND date_trunc('month', since) > date_trunc('month', NEW.since) - interval '10 years' AND date_trunc('month', since) < date_trunc('month', NEW.since) + interval '10 years') THEN
    RAISE EXCEPTION 'club % already had a discount in the last ten years', NEW.club_id USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM finance.distress WHERE club_id = NEW.club_id AND since = NEW.distress_since) THEN
    RAISE EXCEPTION 'club % is not in distress', NEW.club_id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_recovery BEFORE INSERT OR UPDATE ON finance.recovery FOR EACH ROW EXECUTE FUNCTION finance.check_recovery();
CREATE TRIGGER no_delete BEFORE DELETE ON finance.recovery FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON finance.recovery FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change();

ALTER TABLE finance.account
  ADD CONSTRAINT settlement_not_overpaid CHECK (code <> 'settlement' OR (kind = 'liability' AND balance_cents <= 0)),
  ADD CONSTRAINT relief_is_gain CHECK (code <> 'debt_relief' OR kind = 'revenue');
-- No fim da transação, razão e acordos contam a mesma coisa: só deve em settlement quem tem acordo aberto, quem tem não toma empréstimo,
-- e todo desconto lançado está escrito em um acordo.
CREATE FUNCTION finance.recovery_matches_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE club bigint := NEW.club_id; open boolean := EXISTS (SELECT 1 FROM finance.recovery WHERE club_id = NEW.club_id AND ended_on IS NULL); b jsonb;
BEGIN
  SELECT coalesce(jsonb_object_agg(code, balance_cents), '{}') INTO b FROM finance.account WHERE club_id = club AND code IN ('settlement', 'debt_relief', 'loans');
  IF (coalesce((b->>'settlement')::bigint, 0) < 0) <> open OR (open AND coalesce((b->>'loans')::bigint, 0) < 0)
     OR -coalesce((b->>'debt_relief')::bigint, 0) <> (SELECT coalesce(sum(discount_cents), 0) FROM finance.recovery WHERE club_id = club) THEN
    RAISE EXCEPTION 'debt agreements of club % do not match its ledger', club USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER recovery_matches_ledger AFTER UPDATE ON finance.account DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (NEW.code IN ('settlement', 'debt_relief', 'loans')) EXECUTE FUNCTION finance.recovery_matches_ledger();
CREATE CONSTRAINT TRIGGER recovery_matches_ledger AFTER INSERT OR UPDATE ON finance.recovery DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION finance.recovery_matches_ledger();

-- Clube em acordo não compra ninguém.
CREATE FUNCTION transfers.check_buyer_health() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT clubs.created_now(NEW.to_club_id) AND EXISTS (SELECT 1 FROM finance.recovery WHERE club_id = NEW.to_club_id AND ended_on IS NULL) THEN
    RAISE EXCEPTION 'club % is under a debt agreement and cannot buy', NEW.to_club_id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_buyer_health BEFORE INSERT ON transfers.transfer FOR EACH ROW EXECUTE FUNCTION transfers.check_buyer_health();
