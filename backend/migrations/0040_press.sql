-- ===== imprensa (press) =====
-- Uma notícia é um modelo de texto (code) com parâmetros, e aponta para o fato que a originou. O texto não fica aqui: os modelos, por idioma, estão
-- em modules/press/catalog.ts. Uma linha só entra na transação que fecha o dia, e o banco confere o fato antes de aceitá-la.
CREATE SCHEMA press;
CREATE TABLE press.news (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,  -- também é a ordem do feed
  universe_id bigint NOT NULL REFERENCES world.universe, world_day date NOT NULL,
  code text NOT NULL, importance smallint NOT NULL CHECK (importance BETWEEN 1 AND 3),
  category text NOT NULL REFERENCES clubs.team_category,
  -- Os assuntos, para os feeds e para o cliente abrir a página certa.
  club_id bigint NOT NULL, other_club_id bigint, player_id bigint, edition_id bigint,
  -- A origem, além de edition_id: partida, transferência ou decisão de fim de temporada.
  match_id bigint REFERENCES matches.match, negotiation_id bigint REFERENCES transfers.transfer, decision_season int,
  params jsonb NOT NULL CHECK (jsonb_typeof(params) = 'object'),  -- só nomes, como eram no dia, e números; ids ficam nas colunas
  CHECK (club_id <> other_club_id),
  CONSTRAINT source_by_code CHECK (CASE
    WHEN code IN ('title_league', 'title_cup', 'season_champion', 'promoted', 'relegated') THEN edition_id IS NOT NULL AND num_nonnulls(match_id, negotiation_id, decision_season, player_id) = 0
    WHEN code IN ('top_scorer', 'top_scorer_shared') THEN num_nonnulls(edition_id, player_id) = 2 AND num_nonnulls(match_id, negotiation_id, decision_season) = 0
    WHEN code IN ('big_win', 'win_streak', 'loss_streak', 'unbeaten_run') THEN num_nonnulls(match_id, edition_id, other_club_id) = 3 AND num_nonnulls(negotiation_id, decision_season, player_id) = 0
    WHEN code IN ('absence', 'youth_debut') THEN num_nonnulls(match_id, edition_id, other_club_id, player_id) = 4 AND num_nonnulls(negotiation_id, decision_season) = 0
    WHEN code = 'transfer' THEN num_nonnulls(negotiation_id, player_id, other_club_id) = 3 AND num_nonnulls(match_id, edition_id, decision_season) = 0
    WHEN code = 'retirement' THEN num_nonnulls(decision_season, player_id) = 2 AND num_nonnulls(match_id, edition_id, negotiation_id) = 0
    ELSE false END),
  -- A chave natural: o mesmo fato nunca vira notícia duas vezes.
  CONSTRAINT one_per_fact UNIQUE NULLS NOT DISTINCT (universe_id, code, world_day, club_id, player_id, edition_id),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, other_club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id),
  FOREIGN KEY (universe_id, edition_id, category) REFERENCES competitions.edition (universe_id, id, category),
  FOREIGN KEY (universe_id, decision_season, club_id, player_id) REFERENCES contracts.season_decision (universe_id, season, club_id, player_id)
);
CREATE INDEX news_universe ON press.news (universe_id, id);
CREATE INDEX news_club ON press.news (club_id, id);
CREATE INDEX news_other_club ON press.news (other_club_id, id) WHERE other_club_id IS NOT NULL;

-- O fato existe e é o que a notícia diz. Adiado: na importação, o campeão da edição só é preenchido no fim.
CREATE FUNCTION press.check_source() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE ok boolean; n record;
BEGIN
  IF NEW.match_id IS NOT NULL THEN
    SELECT CASE WHEN h.club_id = NEW.club_id THEN 0 ELSE 1 END side, m.status, m.home_score h, m.away_score a,
      (f.universe_id, f.world_day, f.edition_id) = (NEW.universe_id, NEW.world_day, NEW.edition_id)
        AND (NEW.club_id, NEW.other_club_id) IN ((h.club_id, w.club_id), (w.club_id, h.club_id)) same INTO n
      FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id JOIN clubs.team h ON h.id = f.home_team_id JOIN clubs.team w ON w.id = f.away_team_id WHERE m.id = NEW.match_id;
    ok := n.same AND n.status = 'completed' AND CASE
      WHEN NEW.player_id IS NOT NULL THEN (NEW.code = 'youth_debut') = EXISTS (SELECT 1 FROM matches.lineup WHERE match_id = NEW.match_id AND player_id = NEW.player_id)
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
CREATE CONSTRAINT TRIGGER check_source AFTER INSERT ON press.news DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION press.check_source();
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON press.news FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON press.news FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change();
