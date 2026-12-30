-- Ligas de três e quatro turnos: o mesmo mandante recebe o mesmo rival mais de uma vez na mesma fase, em rodadas diferentes.
DROP INDEX competitions.one_home_game_per_stage;
CREATE UNIQUE INDEX one_home_game_per_stage ON competitions.result (edition_id, stage, home_team_id, away_team_id, round) WHERE stage IS NOT NULL;
DROP INDEX calendar.one_home_game_per_stage;
CREATE UNIQUE INDEX one_home_game_per_stage ON calendar.fixture (edition_id, stage, home_team_id, away_team_id, round) WHERE stage IS NOT NULL;
