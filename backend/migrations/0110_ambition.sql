-- ===== ambição do atleta: recusas sem preço e pré-contratos =====
-- Ele pode dizer não a um contrato sem dizer quanto quer: o clube ficou pequeno, está infeliz ou tem proposta melhor de fora.
DO $$ DECLARE c record; BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'contracts.offer'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%long_contract%' LOOP
    EXECUTE format('ALTER TABLE contracts.offer DROP CONSTRAINT %I', c.conname);
  END LOOP;
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'contracts.season_decision'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%no_human_decision%' LOOP
    EXECUTE format('ALTER TABLE contracts.season_decision DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
ALTER TABLE contracts.offer
  ADD CONSTRAINT offer_reason CHECK (reason IN ('wage', 'length', 'club_level', 'long_contract', 'ambition', 'unhappy', 'outside_offer')),
  ADD CONSTRAINT offer_asks CHECK ((asked_wage_cents_month IS NOT NULL) = (outcome = 'refused' AND reason IN ('wage', 'length', 'club_level')) AND (asked_wage_cents_month IS NULL) = (asked_until IS NULL));
ALTER TABLE contracts.season_decision ADD CONSTRAINT decision_reason CHECK (reason IN ('level', 'potential', 'position_need', 'payroll', 'squad_full', 'squad_limit', 'age_limit', 'minimum_squad',
  'no_human_decision', 'player_choice', 'new_generation', 'career_end'));

-- Um clube procura quem está nos últimos seis meses de contrato com outro. Se ele se interessa, decide em decides_on; até lá o clube atual pode renovar.
-- O desfecho não fica aqui: ou virou pré-contrato, ou não.
CREATE TABLE transfers.approach (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL, player_id bigint NOT NULL, from_club_id bigint NOT NULL, to_club_id bigint NOT NULL,
  control text NOT NULL CHECK (control IN ('human', 'ai')),
  made_on date NOT NULL, month int NOT NULL CHECK (month = extract(year FROM made_on) * 100 + extract(month FROM made_on)),
  attempt smallint NOT NULL CONSTRAINT approaches_per_month CHECK (attempt BETWEEN 1 AND 3),
  wage_cents_month bigint NOT NULL CHECK (wage_cents_month > 0),
  contract_until date NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('listening', 'refused')),
  decides_on date, reason text CHECK (reason IN ('wage', 'length', 'club_level', 'ambition')),
  asked_wage_cents_month bigint CHECK (asked_wage_cents_month > 0), asked_until date,
  CHECK (from_club_id <> to_club_id), CHECK ((outcome = 'listening') = (decides_on IS NOT NULL)), CHECK ((outcome = 'refused') = (reason IS NOT NULL)), CHECK (decides_on > made_on),
  CHECK ((asked_wage_cents_month IS NOT NULL) = (outcome = 'refused' AND reason <> 'ambition') AND (asked_wage_cents_month IS NULL) = (asked_until IS NULL)),
  CONSTRAINT approach_season CHECK (extract(month FROM made_on) >= 7 AND extract(year FROM decides_on) = extract(year FROM made_on) AND contract_until > make_date(extract(year FROM made_on)::int + 1, 1, 1)),
  UNIQUE (to_club_id, player_id, month, attempt),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id),
  FOREIGN KEY (universe_id, from_club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, to_club_id) REFERENCES clubs.club (universe_id, id)
);
CREATE INDEX approach_day ON transfers.approach (universe_id, decides_on);
CREATE INDEX approach_from ON transfers.approach (from_club_id, made_on);
CREATE INDEX approach_player ON transfers.approach (player_id, made_on);

CREATE TABLE transfers.pre_contract (
  approach_id bigint PRIMARY KEY REFERENCES transfers.approach,
  universe_id bigint NOT NULL, player_id bigint NOT NULL, from_club_id bigint NOT NULL, to_club_id bigint NOT NULL,
  signed_on date NOT NULL, starts_on date NOT NULL CHECK (starts_on = make_date(extract(year FROM signed_on)::int + 1, 1, 1)),
  contract_until date NOT NULL CHECK (contract_until > starts_on), wage_cents_month bigint NOT NULL CHECK (wage_cents_month > 0),
  CHECK (from_club_id <> to_club_id), UNIQUE (player_id, starts_on),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id),
  FOREIGN KEY (universe_id, from_club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, to_club_id) REFERENCES clubs.club (universe_id, id)
);
CREATE INDEX pre_contract_from ON transfers.pre_contract (from_club_id, starts_on);
CREATE INDEX pre_contract_to ON transfers.pre_contract (to_club_id, starts_on);
CREATE INDEX pre_contract_universe ON transfers.pre_contract (universe_id, signed_on);

CREATE FUNCTION transfers.check_approach() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT transfers.importing(NEW.to_club_id) AND NEW.made_on <> (SELECT current_day FROM world.universe WHERE id = NEW.universe_id) THEN
    RAISE EXCEPTION 'an approach is made today' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_approach BEFORE INSERT ON transfers.approach FOR EACH ROW EXECUTE FUNCTION transfers.check_approach();
-- No dia da assinatura: maior de idade, contrato atual acabando na virada e o novo já no lugar. Depois a virada pode mexer nele, como em qualquer outro.
CREATE FUNCTION transfers.check_pre_contract() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF transfers.importing(NEW.to_club_id) THEN RETURN NULL; END IF;
  IF NOT EXISTS (SELECT 1 FROM transfers.approach a WHERE a.id = NEW.approach_id AND a.outcome = 'listening' AND a.decides_on = NEW.signed_on
       AND (a.universe_id, a.player_id, a.from_club_id, a.to_club_id, a.wage_cents_month, a.contract_until) = (NEW.universe_id, NEW.player_id, NEW.from_club_id, NEW.to_club_id, NEW.wage_cents_month, NEW.contract_until))
     OR NOT EXISTS (SELECT 1 FROM players.player p WHERE p.id = NEW.player_id AND p.birth_date <= NEW.signed_on - interval '18 years')
     OR NOT EXISTS (SELECT 1 FROM contracts.contract c WHERE c.player_id = NEW.player_id AND c.club_id = NEW.from_club_id AND c.period @> NEW.signed_on AND upper(c.period) = NEW.starts_on)
     OR NOT EXISTS (SELECT 1 FROM contracts.contract c WHERE c.player_id = NEW.player_id AND c.club_id = NEW.to_club_id AND c.period = daterange(NEW.starts_on, NEW.contract_until) AND c.wage_cents_month = NEW.wage_cents_month) THEN
    RAISE EXCEPTION 'pre-contract of player % is not valid', NEW.player_id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
CREATE FUNCTION transfers.check_signing_day() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT transfers.importing(NEW.to_club_id) AND NEW.signed_on <> (SELECT current_day FROM world.universe WHERE id = NEW.universe_id) THEN
    RAISE EXCEPTION 'a pre-contract is signed today' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_signing_day BEFORE INSERT ON transfers.pre_contract FOR EACH ROW EXECUTE FUNCTION transfers.check_signing_day();
CREATE CONSTRAINT TRIGGER check_pre_contract AFTER INSERT ON transfers.pre_contract DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION transfers.check_pre_contract();
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['transfers.approach', 'transfers.pre_contract'] LOOP
    EXECUTE format('CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION platform.forbid_change()', t);
    EXECUTE format('CREATE TRIGGER no_truncate BEFORE TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change()', t);
  END LOOP;
END $$;

-- Pré-contrato assinado é notícia, e a procura por um atleta de clube de pessoa também.
ALTER TABLE press.news DROP CONSTRAINT source_by_code,
  ADD CONSTRAINT source_by_code CHECK (CASE
    WHEN code IN ('title_league', 'title_cup', 'season_champion', 'promoted', 'relegated') THEN edition_id IS NOT NULL AND num_nonnulls(match_id, negotiation_id, decision_season, player_id, show_id, loan_id) = 0
    WHEN code = 'runner_up' THEN num_nonnulls(edition_id, other_club_id) = 2 AND num_nonnulls(match_id, negotiation_id, decision_season, player_id, show_id, loan_id) = 0
    WHEN code IN ('top_scorer', 'top_scorer_shared') THEN num_nonnulls(edition_id, player_id) = 2 AND num_nonnulls(match_id, negotiation_id, decision_season, show_id, loan_id) = 0
    WHEN code IN ('cup_upset', 'big_win', 'win_streak', 'loss_streak', 'unbeaten_run', 'moved_by_show', 'moved_match') THEN num_nonnulls(match_id, edition_id, other_club_id) = 3 AND num_nonnulls(negotiation_id, decision_season, player_id, show_id, loan_id) = 0
    WHEN code IN ('absence', 'youth_debut') THEN num_nonnulls(match_id, edition_id, other_club_id, player_id) = 4 AND num_nonnulls(negotiation_id, decision_season, show_id, loan_id) = 0
    WHEN code = 'transfer' THEN num_nonnulls(negotiation_id, player_id, other_club_id) = 3 AND num_nonnulls(match_id, edition_id, decision_season, show_id, loan_id) = 0
    WHEN code = 'retirement' THEN num_nonnulls(decision_season, player_id) = 2 AND num_nonnulls(match_id, edition_id, negotiation_id, show_id, loan_id) = 0
    WHEN code = 'stadium_show' THEN show_id IS NOT NULL AND num_nonnulls(match_id, edition_id, negotiation_id, decision_season, player_id, other_club_id, loan_id) = 0
    WHEN code IN ('courted', 'pre_contract') THEN num_nonnulls(player_id, other_club_id) = 2 AND num_nonnulls(match_id, edition_id, negotiation_id, decision_season, show_id, loan_id) = 0
    WHEN code = 'loan' THEN num_nonnulls(loan_id, player_id, other_club_id) = 3 AND num_nonnulls(match_id, edition_id, negotiation_id, decision_season, show_id) = 0
    ELSE false END);
CREATE FUNCTION press.check_pre_contract_source() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT (NEW.code = 'pre_contract' AND EXISTS (SELECT 1 FROM transfers.pre_contract x WHERE (x.universe_id, x.player_id, x.to_club_id, x.from_club_id, x.signed_on) = (NEW.universe_id, NEW.player_id, NEW.club_id, NEW.other_club_id, NEW.world_day))
    OR NEW.code = 'courted' AND EXISTS (SELECT 1 FROM transfers.approach x WHERE (x.universe_id, x.player_id, x.to_club_id, x.from_club_id, x.made_on, x.outcome) = (NEW.universe_id, NEW.player_id, NEW.club_id, NEW.other_club_id, NEW.world_day, 'listening')))
  THEN RAISE EXCEPTION 'news % does not match its source', NEW.code USING ERRCODE = 'check_violation'; END IF;
  RETURN NULL;
END $$;
DROP TRIGGER check_source ON press.news;
CREATE CONSTRAINT TRIGGER check_source AFTER INSERT ON press.news DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.code NOT IN ('stadium_show', 'moved_by_show', 'moved_match', 'runner_up', 'loan', 'courted', 'pre_contract')) EXECUTE FUNCTION press.check_source();
CREATE CONSTRAINT TRIGGER check_pre_contract_source AFTER INSERT ON press.news DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.code IN ('courted', 'pre_contract')) EXECUTE FUNCTION press.check_pre_contract_source();
