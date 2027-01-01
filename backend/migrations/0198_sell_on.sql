-- Percentual da próxima venda ("manter parte do passe"): quem vende pode ficar com até 50% do que o comprador receber quando revender o atleta.
ALTER TABLE transfers.negotiation ADD COLUMN sell_on_pct smallint NOT NULL DEFAULT 0 CHECK (sell_on_pct BETWEEN 0 AND 50);
ALTER TABLE transfers.move ADD COLUMN sell_on_pct smallint NOT NULL DEFAULT 0 CHECK (sell_on_pct BETWEEN 0 AND 50);

-- A cláusula que nasce de uma transferência. Não se apaga nem muda: vale enquanto o atleta segue com o devedor desde a compra, e se cumpre na primeira
-- venda que o devedor fizer. Quem sai de graça a extingue.
CREATE TABLE transfers.sell_on (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL, player_id bigint NOT NULL, debtor_club_id bigint NOT NULL, creditor_club_id bigint NOT NULL,
  pct smallint NOT NULL CHECK (pct BETWEEN 1 AND 50), negotiation_id bigint NOT NULL, created_on date NOT NULL,
  CHECK (debtor_club_id <> creditor_club_id), UNIQUE (negotiation_id), UNIQUE (universe_id, id),
  FOREIGN KEY (universe_id, negotiation_id) REFERENCES transfers.negotiation (universe_id, id),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id),
  FOREIGN KEY (universe_id, debtor_club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, creditor_club_id) REFERENCES clubs.club (universe_id, id)
);
CREATE INDEX sell_on_debtor ON transfers.sell_on (debtor_club_id, player_id);
CREATE INDEX sell_on_creditor ON transfers.sell_on (creditor_club_id);

-- O que saiu do vendedor de uma transferência para outro clube: o percentual combinado antes, ou a solidariedade a quem formou o atleta.
CREATE TABLE transfers.levy (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL, negotiation_id bigint NOT NULL, kind text NOT NULL CHECK (kind IN ('sell_on', 'solidarity')),
  payer_club_id bigint NOT NULL, receiver_club_id bigint NOT NULL, amount_cents bigint NOT NULL CHECK (amount_cents > 0), made_on date NOT NULL,
  payer_transaction_id bigint NOT NULL, receiver_transaction_id bigint NOT NULL,
  CHECK (payer_club_id <> receiver_club_id),
  FOREIGN KEY (universe_id, negotiation_id) REFERENCES transfers.negotiation (universe_id, id),
  FOREIGN KEY (universe_id, payer_club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, receiver_club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (payer_club_id, payer_transaction_id) REFERENCES finance.transaction (club_id, id),
  FOREIGN KEY (receiver_club_id, receiver_transaction_id) REFERENCES finance.transaction (club_id, id)
);
CREATE INDEX levy_receiver ON transfers.levy (receiver_club_id);
CREATE INDEX levy_payer ON transfers.levy (payer_club_id);
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['sell_on', 'levy'] LOOP
    EXECUTE format('CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON transfers.%I FOR EACH ROW EXECUTE FUNCTION platform.forbid_change()', t);
    EXECUTE format('CREATE TRIGGER no_truncate BEFORE TRUNCATE ON transfers.%I FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change()', t);
  END LOOP;
END $$;
