-- ===== parcelas e bônus por jogos: o que quem compra combina na proposta e paga depois =====
CREATE TABLE transfers.payment_plan (
  negotiation_id bigint PRIMARY KEY, universe_id bigint NOT NULL,
  installments int NOT NULL CHECK (installments BETWEEN 1 AND 3),
  bonus_cents bigint NOT NULL CHECK (bonus_cents >= 0), bonus_games int NOT NULL CHECK (bonus_games >= 0),
  CHECK ((bonus_cents = 0) = (bonus_games = 0)), CHECK (installments > 1 OR bonus_cents > 0),
  FOREIGN KEY (universe_id, negotiation_id) REFERENCES transfers.negotiation (universe_id, id)
);
-- Nasce quando o negócio fecha. Parcela vence num dia (due_on); bônus, quando o atleta completa os jogos (games).
CREATE TABLE transfers.installment (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, universe_id bigint NOT NULL, negotiation_id bigint NOT NULL, player_id bigint NOT NULL,
  payer_club_id bigint NOT NULL, receiver_club_id bigint NOT NULL, amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  agreed_on date NOT NULL, due_on date, games int CHECK (games > 0), paid_on date, payer_transaction_id bigint, receiver_transaction_id bigint,
  CHECK ((due_on IS NULL) <> (games IS NULL)), CHECK (num_nulls(paid_on, payer_transaction_id, receiver_transaction_id) IN (0, 3)), CHECK (payer_club_id <> receiver_club_id),
  FOREIGN KEY (universe_id, negotiation_id) REFERENCES transfers.negotiation (universe_id, id),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id),
  FOREIGN KEY (universe_id, payer_club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, receiver_club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (payer_club_id, payer_transaction_id) REFERENCES finance.transaction (club_id, id),
  FOREIGN KEY (receiver_club_id, receiver_transaction_id) REFERENCES finance.transaction (club_id, id)
);
CREATE INDEX installment_open ON transfers.installment (universe_id) WHERE paid_on IS NULL;

-- O dinheiro que muda de dono no dia é o preço menos as parcelas que ficaram para depois.
CREATE OR REPLACE FUNCTION transfers.check_transfer() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE start date := NEW.completed_on + 1; paid bigint; received bigint; today bigint;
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
  today := NEW.fee_cents - coalesce((SELECT sum(amount_cents) FROM transfers.installment WHERE negotiation_id = NEW.negotiation_id AND due_on IS NOT NULL), 0);
  IF received IS DISTINCT FROM today OR paid IS DISTINCT FROM -today THEN
    RAISE EXCEPTION 'transfer %: money does not match on both sides', NEW.negotiation_id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
