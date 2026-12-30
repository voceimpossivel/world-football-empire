-- ===== o que cada atleta fez em cada partida =====
-- O motor conta por atleta; antes desta migração só a súmula era guardada. Uma linha por quem entrou em campo.
CREATE TABLE matches.player_stats (
  match_id bigint NOT NULL, player_id bigint NOT NULL,
  side smallint NOT NULL CHECK (side IN (0, 1)), starter boolean NOT NULL,
  minutes smallint NOT NULL CHECK (minutes BETWEEN 0 AND 150),
  goals smallint NOT NULL CHECK (goals >= 0), own_goals smallint NOT NULL CHECK (own_goals >= 0), assists smallint NOT NULL CHECK (assists >= 0),
  yellow boolean NOT NULL, red boolean NOT NULL,
  -- Nulos: partida de antes desta tabela, ou motor que não conta por atleta. Nulo não é zero.
  shots smallint, on_target smallint, passes smallint, completed smallint, tackles smallint, tackles_won smallint, interceptions smallint, fouls smallint, saves smallint, distance_m int,
  conceded smallint CHECK (conceded >= 0),              -- gols sofridos pela equipe com ele em campo
  rating numeric(3,1) CHECK (rating BETWEEN 0 AND 10),  -- nulo também para quem quase não jogou
  PRIMARY KEY (match_id, player_id), FOREIGN KEY (match_id, player_id) REFERENCES matches.lineup (match_id, player_id),
  CONSTRAINT measured_together CHECK (num_nonnulls(shots, on_target, passes, completed, tackles, tackles_won, interceptions, fouls, saves, distance_m) IN (0, 10)),
  CONSTRAINT parts_fit CHECK (on_target <= shots AND completed <= passes AND tackles_won <= tackles)
);
CREATE INDEX player_stats_player ON matches.player_stats (player_id, match_id);

-- Partidas já jogadas: o que a súmula e os minutos dizem.
WITH note AS (
  SELECT match_id, type, CASE WHEN type = 'goal' AND detail ~ '(^| )own=1( |$)' THEN 1 - side ELSE side END side, detail ~ '(^| )own=1( |$)' own,
    substring(detail FROM '(?:^| )player=([0-9]{1,3})(?: |$)')::int author, substring(detail FROM '(?:^| )assist=([0-9]{1,3})(?: |$)')::int helper
  FROM matches.match_event WHERE type IN ('goal', 'yellow_card', 'red_card')
), fact AS (
  SELECT match_id, side, i, sum(g)::int goals, sum(o)::int own_goals, sum(a)::int assists, bool_or(y) yellow, bool_or(r) red FROM (
    SELECT match_id, side, author i, (type = 'goal' AND NOT own)::int g, (type = 'goal' AND own)::int o, 0 a, type = 'yellow_card' y, type = 'red_card' r FROM note WHERE author IS NOT NULL
    UNION ALL SELECT match_id, side, helper, 0, 0, 1, false, false FROM note WHERE type = 'goal' AND helper IS NOT NULL) x GROUP BY 1, 2, 3
)
INSERT INTO matches.player_stats (match_id, player_id, side, starter, minutes, goals, own_goals, assists, yellow, red)
SELECT l.match_id, l.player_id, l.side, l.roster_index < 11, n.minutes, coalesce(f.goals, 0), coalesce(f.own_goals, 0), coalesce(f.assists, 0), coalesce(f.yellow, false), coalesce(f.red, false)
FROM matches.lineup l JOIN matches.match m ON m.id = l.match_id AND m.status = 'completed' JOIN academy.match_minutes n ON n.match_id = l.match_id AND n.player_id = l.player_id AND n.minutes > 0
LEFT JOIN fact f ON f.match_id = l.match_id AND f.side = l.side AND f.i = l.roster_index;

CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON matches.player_stats FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON matches.player_stats FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change();
