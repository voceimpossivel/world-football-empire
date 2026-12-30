-- Notícias de estádio: o show que começa hoje na casa de um clube e o jogo oficial levado a outro estádio.
ALTER TABLE press.news ADD COLUMN show_id bigint REFERENCES infrastructure.show, DROP CONSTRAINT source_by_code,
  ADD CONSTRAINT source_by_code CHECK (CASE
    WHEN code IN ('title_league', 'title_cup', 'season_champion', 'promoted', 'relegated') THEN edition_id IS NOT NULL AND num_nonnulls(match_id, negotiation_id, decision_season, player_id, show_id) = 0
    WHEN code IN ('top_scorer', 'top_scorer_shared') THEN num_nonnulls(edition_id, player_id) = 2 AND num_nonnulls(match_id, negotiation_id, decision_season, show_id) = 0
    WHEN code IN ('cup_upset', 'big_win', 'win_streak', 'loss_streak', 'unbeaten_run', 'moved_by_show', 'moved_match') THEN num_nonnulls(match_id, edition_id, other_club_id) = 3 AND num_nonnulls(negotiation_id, decision_season, player_id, show_id) = 0
    WHEN code IN ('absence', 'youth_debut') THEN num_nonnulls(match_id, edition_id, other_club_id, player_id) = 4 AND num_nonnulls(negotiation_id, decision_season, show_id) = 0
    WHEN code = 'transfer' THEN num_nonnulls(negotiation_id, player_id, other_club_id) = 3 AND num_nonnulls(match_id, edition_id, decision_season, show_id) = 0
    WHEN code = 'retirement' THEN num_nonnulls(decision_season, player_id) = 2 AND num_nonnulls(match_id, edition_id, negotiation_id, show_id) = 0
    WHEN code = 'stadium_show' THEN show_id IS NOT NULL AND num_nonnulls(match_id, edition_id, negotiation_id, decision_season, player_id, other_club_id) = 0
    ELSE false END);

-- Estas três têm a própria conferência; as outras seguem na da 0044, sem mudança.
CREATE FUNCTION press.check_stadium_source() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE ok boolean;
BEGIN
  IF NEW.code = 'stadium_show' THEN
    ok := EXISTS (SELECT 1 FROM infrastructure.show x WHERE x.id = NEW.show_id AND x.answer = 'accepted'
      AND (x.universe_id, x.club_id, x.starts_on, x.nights) = (NEW.universe_id, NEW.club_id, NEW.world_day, (NEW.params->>'count')::int));
  ELSE
    ok := EXISTS (SELECT 1 FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id JOIN infrastructure.venue v ON v.fixture_id = f.id
      JOIN clubs.team h ON h.id = f.home_team_id JOIN clubs.team w ON w.id = f.away_team_id
      WHERE m.id = NEW.match_id AND m.status = 'completed' AND (f.universe_id, f.world_day, f.edition_id, h.club_id, w.club_id) = (NEW.universe_id, NEW.world_day, NEW.edition_id, NEW.club_id, NEW.other_club_id)
        AND CASE NEW.code WHEN 'moved_by_show' THEN v.reason = 'show' ELSE v.reason IN ('chosen', 'demand') END);
  END IF;
  IF ok IS NOT TRUE THEN RAISE EXCEPTION 'news % does not match its source', NEW.code USING ERRCODE = 'check_violation'; END IF;
  RETURN NULL;
END $$;
DROP TRIGGER check_source ON press.news;
CREATE CONSTRAINT TRIGGER check_source AFTER INSERT ON press.news DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.code NOT IN ('stadium_show', 'moved_by_show', 'moved_match')) EXECUTE FUNCTION press.check_source();
CREATE CONSTRAINT TRIGGER check_stadium_source AFTER INSERT ON press.news DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.code IN ('stadium_show', 'moved_by_show', 'moved_match')) EXECUTE FUNCTION press.check_stadium_source();
