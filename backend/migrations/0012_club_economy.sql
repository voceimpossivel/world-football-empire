-- ===== saldo por conta, mantido pelas partidas =====
-- Somar o histórico inteiro fica mais lento a cada temporada. O saldo mora na conta, só muda por gatilho e é conferível contra as partidas.
ALTER TABLE finance.account ADD COLUMN balance_cents bigint NOT NULL DEFAULT 0;
UPDATE finance.account a SET balance_cents = s.total FROM (SELECT account_id, sum(amount_cents)::bigint total FROM finance.entry GROUP BY 1) s WHERE s.account_id = a.id;
ALTER TABLE finance.account
  -- Caixa negativo não existe: quem não pode pagar toma empréstimo ou fica devendo em payables, à vista de todos.
  ADD CONSTRAINT cash_not_negative CHECK (code <> 'cash' OR balance_cents >= 0),
  -- Não se paga mais do que se deve.
  ADD CONSTRAINT debt_not_overpaid CHECK (code NOT IN ('loans', 'payables') OR balance_cents <= 0),
  ADD CONSTRAINT payables_is_liability CHECK (code <> 'payables' OR kind = 'liability');
ALTER TABLE finance.account SET (fillfactor = 50);

-- Aperto financeiro: do primeiro dia com contas em atraso até a quitação. Linhas criadas e encerradas pelo próprio razão.
CREATE TABLE finance.distress (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  club_id bigint NOT NULL REFERENCES clubs.club,
  since date NOT NULL, until date CHECK (until >= since),
  peak_cents bigint NOT NULL CHECK (peak_cents > 0)  -- maior atraso do período
);
CREATE UNIQUE INDEX one_open_distress ON finance.distress (club_id) WHERE until IS NULL;
CREATE INDEX distress_club ON finance.distress (club_id, since);

CREATE FUNCTION finance.apply_entries() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Sempre na mesma ordem, para lançamentos simultâneos não se travarem.
  PERFORM 1 FROM finance.account WHERE id IN (SELECT account_id FROM added) ORDER BY id FOR NO KEY UPDATE;
  UPDATE finance.account a SET balance_cents = a.balance_cents + d.total
    FROM (SELECT account_id, sum(amount_cents)::bigint total FROM added GROUP BY 1) d WHERE a.id = d.account_id;
  IF EXISTS (SELECT 1 FROM added e JOIN finance.account a ON a.id = e.account_id WHERE a.code = 'payables') THEN
    INSERT INTO finance.distress AS d (club_id, since, peak_cents)
      SELECT a.club_id, max(t.world_day), -a.balance_cents FROM added e JOIN finance.account a ON a.id = e.account_id
      JOIN finance.transaction t ON t.id = e.transaction_id WHERE a.code = 'payables' AND a.balance_cents < 0 GROUP BY a.id
      ON CONFLICT (club_id) WHERE until IS NULL DO UPDATE SET peak_cents = greatest(d.peak_cents, excluded.peak_cents);
    UPDATE finance.distress d SET until = greatest(x.day, d.since)
      FROM (SELECT a.club_id, max(t.world_day) AS day FROM added e JOIN finance.account a ON a.id = e.account_id
        JOIN finance.transaction t ON t.id = e.transaction_id WHERE a.code = 'payables' AND a.balance_cents = 0 GROUP BY a.id) x
      WHERE d.club_id = x.club_id AND d.until IS NULL;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER apply_entries AFTER INSERT ON finance.entry REFERENCING NEW TABLE AS added FOR EACH STATEMENT EXECUTE FUNCTION finance.apply_entries();

CREATE FUNCTION finance.protect_account() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.balance_cents <> 0 THEN RAISE EXCEPTION 'balance follows finance.entry' USING ERRCODE = 'integrity_constraint_violation'; END IF;
    RETURN NEW;
  END IF;
  IF (NEW.id, NEW.club_id, NEW.code, NEW.kind) IS DISTINCT FROM (OLD.id, OLD.club_id, OLD.code, OLD.kind) THEN
    RAISE EXCEPTION 'account % is immutable', OLD.id USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  -- Profundidade 1: alguém escreveu direto na conta, e não por meio de uma partida.
  IF NEW.balance_cents <> OLD.balance_cents AND pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'balance follows finance.entry' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER protect_account BEFORE INSERT OR UPDATE ON finance.account FOR EACH ROW EXECUTE FUNCTION finance.protect_account();
CREATE FUNCTION finance.only_by_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF pg_trigger_depth() < 2 THEN RAISE EXCEPTION 'distress follows finance.entry' USING ERRCODE = 'integrity_constraint_violation'; END IF;
  RETURN CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER only_by_ledger BEFORE INSERT OR UPDATE OR DELETE ON finance.distress FOR EACH ROW EXECUTE FUNCTION finance.only_by_ledger();

-- Receita e extrato por período.
CREATE INDEX transaction_club_day ON finance.transaction (club_id, world_day);

-- ===== fechamento mensal =====
-- Um mês só fecha uma vez por universo: repetir não refaz a conta do empréstimo com o caixa já movimentado.
CREATE TABLE finance.closing (
  universe_id bigint NOT NULL REFERENCES world.universe, month date NOT NULL CHECK (extract(day FROM month) = 1),
  closed_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (universe_id, month)
);
-- Tamanho do mercado de cada país, em milésimos do padrão. Medido uma vez, a partir da folha inicial dos clubes, e fixo.
CREATE TABLE finance.market (
  universe_id bigint NOT NULL, country_id bigint NOT NULL, size_permille int NOT NULL CHECK (size_permille BETWEEN 100 AND 5000),
  PRIMARY KEY (universe_id, country_id), FOREIGN KEY (universe_id, country_id) REFERENCES world.country (universe_id, id)
);

-- ===== público das partidas =====
CREATE TABLE matches.attendance (
  match_id bigint PRIMARY KEY REFERENCES matches.match,
  capacity int NOT NULL CHECK (capacity > 0),  -- a do estádio no dia do jogo
  spectators int NOT NULL CHECK (spectators >= 0), CHECK (spectators <= capacity)
);
CREATE FUNCTION matches.require_completed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM matches.match WHERE id = NEW.match_id AND status = 'completed';
  IF NOT FOUND THEN RAISE EXCEPTION 'match % is not completed', NEW.match_id USING ERRCODE = 'integrity_constraint_violation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER completed_only BEFORE INSERT ON matches.attendance FOR EACH ROW EXECUTE FUNCTION matches.require_completed();

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['finance.closing', 'finance.market', 'matches.attendance'] LOOP
    EXECUTE format('CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION platform.forbid_change()', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['finance.closing', 'finance.market', 'finance.distress', 'finance.account', 'matches.attendance'] LOOP
    EXECUTE format('CREATE TRIGGER no_truncate BEFORE TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change()', t);
  END LOOP;
END $$;
