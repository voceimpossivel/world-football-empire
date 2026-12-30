-- Notícia do empréstimo combinado no dia: quem recebe é o clube da notícia, e o dono é o outro.
ALTER TABLE press.news ADD COLUMN loan_id bigint REFERENCES transfers.loan, DROP CONSTRAINT source_by_code,
  ADD CONSTRAINT source_by_code CHECK (CASE
    WHEN code IN ('title_league', 'title_cup', 'season_champion', 'promoted', 'relegated') THEN edition_id IS NOT NULL AND num_nonnulls(match_id, negotiation_id, decision_season, player_id, show_id, loan_id) = 0
    WHEN code = 'runner_up' THEN num_nonnulls(edition_id, other_club_id) = 2 AND num_nonnulls(match_id, negotiation_id, decision_season, player_id, show_id, loan_id) = 0
    WHEN code IN ('top_scorer', 'top_scorer_shared') THEN num_nonnulls(edition_id, player_id) = 2 AND num_nonnulls(match_id, negotiation_id, decision_season, show_id, loan_id) = 0
    WHEN code IN ('cup_upset', 'big_win', 'win_streak', 'loss_streak', 'unbeaten_run', 'moved_by_show', 'moved_match') THEN num_nonnulls(match_id, edition_id, other_club_id) = 3 AND num_nonnulls(negotiation_id, decision_season, player_id, show_id, loan_id) = 0
    WHEN code IN ('absence', 'youth_debut') THEN num_nonnulls(match_id, edition_id, other_club_id, player_id) = 4 AND num_nonnulls(negotiation_id, decision_season, show_id, loan_id) = 0
    WHEN code = 'transfer' THEN num_nonnulls(negotiation_id, player_id, other_club_id) = 3 AND num_nonnulls(match_id, edition_id, decision_season, show_id, loan_id) = 0
    WHEN code = 'retirement' THEN num_nonnulls(decision_season, player_id) = 2 AND num_nonnulls(match_id, edition_id, negotiation_id, show_id, loan_id) = 0
    WHEN code = 'stadium_show' THEN show_id IS NOT NULL AND num_nonnulls(match_id, edition_id, negotiation_id, decision_season, player_id, other_club_id, loan_id) = 0
    WHEN code = 'loan' THEN num_nonnulls(loan_id, player_id, other_club_id) = 3 AND num_nonnulls(match_id, edition_id, negotiation_id, decision_season, show_id) = 0
    ELSE false END);

CREATE FUNCTION press.check_loan_source() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM transfers.loan l WHERE l.id = NEW.loan_id
    AND (l.universe_id, l.agreed_on, l.player_id, l.host_club_id, l.owner_club_id, l.host_category) = (NEW.universe_id, NEW.world_day, NEW.player_id, NEW.club_id, NEW.other_club_id, NEW.category))
  THEN RAISE EXCEPTION 'news % does not match its source', NEW.code USING ERRCODE = 'check_violation'; END IF;
  RETURN NULL;
END $$;
DROP TRIGGER check_source ON press.news;
CREATE CONSTRAINT TRIGGER check_source AFTER INSERT ON press.news DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.code NOT IN ('stadium_show', 'moved_by_show', 'moved_match', 'runner_up', 'loan')) EXECUTE FUNCTION press.check_source();
CREATE CONSTRAINT TRIGGER check_loan_source AFTER INSERT ON press.news DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.code = 'loan') EXECUTE FUNCTION press.check_loan_source();
