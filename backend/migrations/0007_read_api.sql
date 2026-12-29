-- ===== permissões de leitura =====
INSERT INTO permissions.role_permission VALUES
  ('owner','squad.view'),('owner','contracts.view'),('owner','finance.view'),
  ('coach','squad.view'),
  ('sporting_director','squad.view'),('sporting_director','contracts.view'),
  ('finance_director','finance.view'),('finance_director','contracts.view'),
  ('youth_coordinator','squad.view');

-- ===== índices das consultas da interface de gestão =====
CREATE INDEX club_role_club ON permissions.club_role (club_id);
-- Jogos de uma equipe em ordem de data, paginados por (world_day, id).
CREATE INDEX fixture_home ON calendar.fixture (home_team_id, world_day, id);
CREATE INDEX fixture_away ON calendar.fixture (away_team_id, world_day, id);
