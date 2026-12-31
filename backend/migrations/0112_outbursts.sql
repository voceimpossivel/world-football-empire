-- ===== vestiário: quem quer sair força a saída, e o empresário pede aumento. Só no profissional de clube de pessoa. =====
-- Sorteado pelo jogo, nunca fato real de atleta. slack: treina mal. statement: diz à imprensa que quer sair.
CREATE TABLE squad.outburst (
  universe_id bigint NOT NULL, club_id bigint NOT NULL, player_id bigint NOT NULL, happened_on date NOT NULL,
  kind text NOT NULL CHECK (kind IN ('slack', 'statement')),
  PRIMARY KEY (player_id, happened_on),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id)
);
CREATE INDEX outburst_club ON squad.outburst (club_id, happened_on);
-- Pedido de aumento, pelo empresário. O salário pedido vale até o fim do contrato atual; sem resposta no prazo, conta como não.
CREATE TABLE squad.raise_request (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL, club_id bigint NOT NULL, player_id bigint NOT NULL, made_on date NOT NULL,
  reason text NOT NULL CHECK (reason IN ('valued', 'offer')),
  wage_cents_month bigint NOT NULL CHECK (wage_cents_month > 0),
  UNIQUE (player_id, made_on),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id)
);
CREATE INDEX raise_request_club ON squad.raise_request (club_id, made_on);
CREATE TABLE squad.raise_answer (
  request_id bigint PRIMARY KEY REFERENCES squad.raise_request,
  answered_on date NOT NULL, accepted boolean NOT NULL
);
DO $$ DECLARE t text; c record; BEGIN
  FOREACH t IN ARRAY ARRAY['squad.outburst', 'squad.raise_request', 'squad.raise_answer'] LOOP
    EXECUTE format('CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION platform.forbid_change()', t);
    EXECUTE format('CREATE TRIGGER no_truncate BEFORE TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change()', t);
  END LOOP;
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'squad.unrest'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%sidelined%' LOOP
    EXECUTE format('ALTER TABLE squad.unrest DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
ALTER TABLE squad.unrest ADD CONSTRAINT unrest_causes CHECK (causes <@ ARRAY['minutes', 'promise', 'offer', 'wage', 'ambition', 'exit', 'sidelined', 'raise']);

-- A declaração é notícia.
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
    WHEN code = 'statement' THEN player_id IS NOT NULL AND num_nonnulls(match_id, edition_id, negotiation_id, decision_season, show_id, other_club_id, loan_id) = 0
    ELSE false END);
CREATE FUNCTION press.check_statement_source() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM squad.outburst o WHERE o.kind = 'statement' AND (o.universe_id, o.club_id, o.player_id, o.happened_on) = (NEW.universe_id, NEW.club_id, NEW.player_id, NEW.world_day))
  THEN RAISE EXCEPTION 'news % does not match its source', NEW.code USING ERRCODE = 'check_violation'; END IF;
  RETURN NULL;
END $$;
DROP TRIGGER check_source ON press.news;
CREATE CONSTRAINT TRIGGER check_source AFTER INSERT ON press.news DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.code NOT IN ('stadium_show', 'moved_by_show', 'moved_match', 'runner_up', 'loan', 'courted', 'pre_contract', 'statement')) EXECUTE FUNCTION press.check_source();
CREATE CONSTRAINT TRIGGER check_statement_source AFTER INSERT ON press.news DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.code = 'statement') EXECUTE FUNCTION press.check_statement_source();
