-- Copa nacional: a eliminação de um clube da divisão principal por um de divisão inferior passa a ser notícia. Só entra o código novo; o resto é a 0040.
ALTER TABLE press.news DROP CONSTRAINT source_by_code,
  ADD CONSTRAINT source_by_code CHECK (CASE
    WHEN code IN ('title_league', 'title_cup', 'season_champion', 'promoted', 'relegated') THEN edition_id IS NOT NULL AND num_nonnulls(match_id, negotiation_id, decision_season, player_id) = 0
    WHEN code IN ('top_scorer', 'top_scorer_shared') THEN num_nonnulls(edition_id, player_id) = 2 AND num_nonnulls(match_id, negotiation_id, decision_season) = 0
    WHEN code IN ('cup_upset', 'big_win', 'win_streak', 'loss_streak', 'unbeaten_run') THEN num_nonnulls(match_id, edition_id, other_club_id) = 3 AND num_nonnulls(negotiation_id, decision_season, player_id) = 0
    WHEN code IN ('absence', 'youth_debut') THEN num_nonnulls(match_id, edition_id, other_club_id, player_id) = 4 AND num_nonnulls(negotiation_id, decision_season) = 0
    WHEN code = 'transfer' THEN num_nonnulls(negotiation_id, player_id, other_club_id) = 3 AND num_nonnulls(match_id, edition_id, decision_season) = 0
    WHEN code = 'retirement' THEN num_nonnulls(decision_season, player_id) = 2 AND num_nonnulls(match_id, edition_id, negotiation_id) = 0
    ELSE false END);

CREATE FUNCTION press.tier_of(team bigint, season text) RETURNS int LANGUAGE sql STABLE AS $$
  SELECT c.tier FROM competitions.entry n JOIN competitions.edition e ON e.id = n.edition_id JOIN competitions.competition c ON c.id = e.competition_id WHERE n.team_id = $1 AND n.league_season = $2
$$;
CREATE OR REPLACE FUNCTION press.check_source() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE ok boolean; n record;
BEGIN
  IF NEW.match_id IS NOT NULL THEN
    SELECT CASE WHEN h.club_id = NEW.club_id THEN 0 ELSE 1 END side, m.status, m.home_score h, m.away_score a,
      (f.universe_id, f.world_day, f.edition_id) = (NEW.universe_id, NEW.world_day, NEW.edition_id)
        AND (NEW.club_id, NEW.other_club_id) IN ((h.club_id, w.club_id), (w.club_id, h.club_id)) same INTO n
      FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id JOIN clubs.team h ON h.id = f.home_team_id JOIN clubs.team w ON w.id = f.away_team_id WHERE m.id = NEW.match_id;
    ok := n.same AND n.status = 'completed' AND CASE
      WHEN NEW.player_id IS NOT NULL THEN (NEW.code = 'youth_debut') = EXISTS (SELECT 1 FROM matches.lineup WHERE match_id = NEW.match_id AND player_id = NEW.player_id)
      WHEN NEW.code = 'cup_upset' THEN EXISTS (SELECT 1 FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id JOIN competitions.tie t ON (t.edition_id, t.round, t.slot) = (f.edition_id, f.round, f.slot)
        JOIN clubs.team w ON w.id = t.winner_team_id AND w.club_id = NEW.club_id JOIN clubs.team l ON l.id IN (t.home_team_id, t.away_team_id) AND l.club_id = NEW.other_club_id
        JOIN competitions.edition e ON e.id = t.edition_id
        WHERE m.id = NEW.match_id AND press.tier_of(l.id, e.season) = 1 AND press.tier_of(w.id, e.season) > 1)
      ELSE ((NEW.params->>'goalsFor')::int, (NEW.params->>'goalsAgainst')::int) = CASE n.side WHEN 0 THEN (n.h::int, n.a::int) ELSE (n.a::int, n.h::int) END END;
  ELSIF NEW.code IN ('title_league', 'title_cup', 'season_champion') THEN
    ok := EXISTS (SELECT 1 FROM competitions.edition e JOIN clubs.team t ON t.id = e.champion_team_id WHERE e.id = NEW.edition_id AND t.club_id = NEW.club_id);
  ELSIF NEW.code IN ('promoted', 'relegated') THEN
    ok := EXISTS (SELECT 1 FROM competitions.final_standing s JOIN clubs.team t ON t.id = s.team_id WHERE s.edition_id = NEW.edition_id AND t.club_id = NEW.club_id AND s.outcome = NEW.code);
  ELSIF NEW.negotiation_id IS NOT NULL THEN
    ok := EXISTS (SELECT 1 FROM transfers.transfer t WHERE t.negotiation_id = NEW.negotiation_id
      AND (t.universe_id, t.player_id, t.to_club_id, t.from_club_id, t.completed_on) = (NEW.universe_id, NEW.player_id, NEW.club_id, NEW.other_club_id, NEW.world_day));
  ELSIF NEW.code = 'retirement' THEN
    ok := EXISTS (SELECT 1 FROM contracts.season_decision d WHERE (d.universe_id, d.season, d.club_id, d.player_id) = (NEW.universe_id, NEW.decision_season, NEW.club_id, NEW.player_id) AND d.kind = 'retired' AND d.decided_on = NEW.world_day);
  ELSE  -- artilharia: a conta dos gols é do código; aqui, que a edição acabou e que o atleta jogou nela
    ok := EXISTS (SELECT 1 FROM competitions.edition e JOIN calendar.fixture f ON f.edition_id = e.id JOIN matches.match m ON m.fixture_id = f.id JOIN matches.lineup l ON l.match_id = m.id
      WHERE e.id = NEW.edition_id AND e.state = 'finished' AND l.player_id = NEW.player_id);
  END IF;
  IF ok IS NOT TRUE THEN RAISE EXCEPTION 'news % does not match its source', NEW.code USING ERRCODE = 'check_violation'; END IF;
  RETURN NULL;
END $$;
