-- ===== empréstimos =====
-- O atleta joga por outro clube até o fim do ano e volta. Enquanto isso o contrato dele com o dono fica suspenso: o banco já garante um contrato por
-- dia, então são três períodos seguidos (dono, quem recebeu, dono). Aqui fica o acordo entre os clubes.
CREATE TABLE transfers.loan (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL, player_id bigint NOT NULL,
  owner_club_id bigint NOT NULL, host_club_id bigint NOT NULL,
  owner_category text NOT NULL REFERENCES clubs.team_category, host_category text NOT NULL REFERENCES clubs.team_category,
  role text NOT NULL CHECK (role IN ('starter', 'rotation')),  -- o papel que quem recebeu via para ele no dia do acordo
  agreed_on date NOT NULL, starts_on date NOT NULL CHECK (starts_on = agreed_on + 1),
  ends_on date NOT NULL,       -- fim combinado, exclusivo
  recalled_on date,            -- fim antecipado, exclusivo: o dia em que ele já é do dono de novo
  wage_cents_month bigint NOT NULL CHECK (wage_cents_month >= 0),
  -- A parte do dono no salário, paga adiantada. Zero: quem recebeu paga tudo.
  subsidy_cents bigint NOT NULL CHECK (subsidy_cents >= 0),
  paid_transaction_id bigint, received_transaction_id bigint,
  CHECK (owner_club_id <> host_club_id), CHECK (starts_on < ends_on), CHECK (recalled_on > starts_on AND recalled_on < ends_on),
  CHECK ((subsidy_cents = 0) = (paid_transaction_id IS NULL)), CHECK ((subsidy_cents = 0) = (received_transaction_id IS NULL)),
  EXCLUDE USING gist (player_id WITH =, daterange(starts_on, coalesce(recalled_on, ends_on)) WITH &&),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id),
  FOREIGN KEY (universe_id, owner_club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, host_club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (owner_club_id, paid_transaction_id) REFERENCES finance.transaction (club_id, id),
  FOREIGN KEY (host_club_id, received_transaction_id) REFERENCES finance.transaction (club_id, id)
);
CREATE INDEX loan_owner ON transfers.loan (owner_club_id, starts_on);
CREATE INDEX loan_universe ON transfers.loan (universe_id);
CREATE FUNCTION transfers.recall_loan_once() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.recalled_on IS NOT NULL OR to_jsonb(NEW) - 'recalled_on' <> to_jsonb(OLD) - 'recalled_on' THEN
    RAISE EXCEPTION 'a loan can only be recalled, once' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER recall_once BEFORE UPDATE ON transfers.loan FOR EACH ROW EXECUTE FUNCTION transfers.recall_loan_once();
CREATE TRIGGER no_delete BEFORE DELETE ON transfers.loan FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON transfers.loan FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change();
-- Menor de 16 não é emprestado, e com 16 ou 17 só dentro do país: a mesma proteção das transferências.
CREATE FUNCTION transfers.check_loan() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT transfers.importing(NEW.host_club_id) THEN PERFORM transfers.check_minor(NEW.player_id, NEW.owner_club_id, NEW.host_club_id, NEW.agreed_on, NEW.ends_on); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_loan BEFORE INSERT ON transfers.loan FOR EACH ROW EXECUTE FUNCTION transfers.check_loan();
