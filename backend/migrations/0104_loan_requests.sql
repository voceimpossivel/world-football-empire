-- ===== pedidos de empréstimo: um clube da IA pede um atleta ao clube de uma pessoa =====
-- Só o pedido fica aqui. Aceitar é emprestar pelo caminho de sempre (transfers.loan); recusar marca declined_on; sem resposta, o pedido vence.
CREATE TABLE transfers.loan_request (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL, player_id bigint NOT NULL,
  owner_club_id bigint NOT NULL, host_club_id bigint NOT NULL,
  asked_on date NOT NULL, valid_until date NOT NULL CHECK (valid_until > asked_on),  -- último dia para responder
  declined_on date CHECK (declined_on BETWEEN asked_on AND valid_until),
  CHECK (owner_club_id <> host_club_id),
  EXCLUDE USING gist (player_id WITH =, daterange(asked_on, valid_until, '[]') WITH &&),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id),
  FOREIGN KEY (universe_id, owner_club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, host_club_id) REFERENCES clubs.club (universe_id, id)
);
CREATE INDEX loan_request_owner ON transfers.loan_request (owner_club_id, valid_until);
CREATE INDEX loan_request_universe ON transfers.loan_request (universe_id);
CREATE FUNCTION transfers.decline_request_once() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.declined_on IS NOT NULL OR to_jsonb(NEW) - 'declined_on' <> to_jsonb(OLD) - 'declined_on' THEN
    RAISE EXCEPTION 'a loan request can only be declined, once' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER decline_once BEFORE UPDATE ON transfers.loan_request FOR EACH ROW EXECUTE FUNCTION transfers.decline_request_once();
CREATE TRIGGER no_delete BEFORE DELETE ON transfers.loan_request FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON transfers.loan_request FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change();
