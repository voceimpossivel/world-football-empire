-- Quem perde a decisão de uma copa também vira notícia, com o campeão do outro lado.
ALTER TABLE press.news DROP CONSTRAINT source_by_code,
  ADD CONSTRAINT source_by_code CHECK (CASE
    WHEN code IN ('title_league', 'title_cup', 'season_champion', 'promoted', 'relegated') THEN edition_id IS NOT NULL AND num_nonnulls(match_id, negotiation_id, decision_season, player_id, show_id) = 0
    WHEN code = 'runner_up' THEN num_nonnulls(edition_id, other_club_id) = 2 AND num_nonnulls(match_id, negotiation_id, decision_season, player_id, show_id) = 0
    WHEN code IN ('top_scorer', 'top_scorer_shared') THEN num_nonnulls(edition_id, player_id) = 2 AND num_nonnulls(match_id, negotiation_id, decision_season, show_id) = 0
    WHEN code IN ('cup_upset', 'big_win', 'win_streak', 'loss_streak', 'unbeaten_run', 'moved_by_show', 'moved_match') THEN num_nonnulls(match_id, edition_id, other_club_id) = 3 AND num_nonnulls(negotiation_id, decision_season, player_id, show_id) = 0
    WHEN code IN ('absence', 'youth_debut') THEN num_nonnulls(match_id, edition_id, other_club_id, player_id) = 4 AND num_nonnulls(negotiation_id, decision_season, show_id) = 0
    WHEN code = 'transfer' THEN num_nonnulls(negotiation_id, player_id, other_club_id) = 3 AND num_nonnulls(match_id, edition_id, decision_season, show_id) = 0
    WHEN code = 'retirement' THEN num_nonnulls(decision_season, player_id) = 2 AND num_nonnulls(match_id, edition_id, negotiation_id, show_id) = 0
    WHEN code = 'stadium_show' THEN show_id IS NOT NULL AND num_nonnulls(match_id, edition_id, negotiation_id, decision_season, player_id, other_club_id) = 0
    ELSE false END);

-- O vice é quem o campeão venceu no último confronto dele, que não pode ter fase depois.
CREATE FUNCTION press.runner_up_of(edition bigint) RETURNS bigint LANGUAGE sql STABLE AS $$
  SELECT CASE t.winner_team_id WHEN t.home_team_id THEN t.away_team_id ELSE t.home_team_id END
  FROM competitions.edition e JOIN competitions.tie t ON t.edition_id = e.id AND t.winner_team_id = e.champion_team_id
  WHERE e.id = $1 AND e.state = 'finished' AND t.round = (SELECT max(round) FROM competitions.tie WHERE edition_id = $1)
$$;
CREATE FUNCTION press.check_runner_up_source() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM competitions.edition e JOIN clubs.team w ON w.id = e.champion_team_id JOIN clubs.team l ON l.id = press.runner_up_of(e.id)
    WHERE e.id = NEW.edition_id AND (l.club_id, w.club_id) = (NEW.club_id, NEW.other_club_id))
  THEN RAISE EXCEPTION 'news % does not match its source', NEW.code USING ERRCODE = 'check_violation'; END IF;
  RETURN NULL;
END $$;
DROP TRIGGER check_source ON press.news;
CREATE CONSTRAINT TRIGGER check_source AFTER INSERT ON press.news DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.code NOT IN ('stadium_show', 'moved_by_show', 'moved_match', 'runner_up')) EXECUTE FUNCTION press.check_source();
CREATE CONSTRAINT TRIGGER check_runner_up_source AFTER INSERT ON press.news DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.code = 'runner_up') EXECUTE FUNCTION press.check_runner_up_source();
