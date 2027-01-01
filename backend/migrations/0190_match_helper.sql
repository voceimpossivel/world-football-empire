-- A comissão faz as trocas e poupa titulares do clube de pessoa. Ligada por padrão: guarda-se só quem desligou e quem a pessoa marcou para não sair.
CREATE TABLE matches.helper_off (
  universe_id bigint NOT NULL, team_id bigint PRIMARY KEY,
  FOREIGN KEY (universe_id, team_id) REFERENCES clubs.team (universe_id, id)
);
CREATE TABLE matches.kept_player (
  universe_id bigint NOT NULL, team_id bigint NOT NULL, player_id bigint NOT NULL,
  PRIMARY KEY (team_id, player_id),
  FOREIGN KEY (universe_id, team_id) REFERENCES clubs.team (universe_id, id),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id)
);

-- A ordem da comissão no clube de pessoa não tem autor, como a do treinador da IA, mas vem marcada: só trocas, e só ela passa no lado de uma pessoa.
ALTER TABLE matches.command ADD COLUMN helper boolean NOT NULL DEFAULT false CHECK (NOT helper OR (user_id IS NULL AND type = 4));
DROP TRIGGER check_coach_order ON matches.command;
CREATE TRIGGER check_coach_order BEFORE INSERT ON matches.command FOR EACH ROW WHEN (NEW.user_id IS NULL AND NOT NEW.helper) EXECUTE FUNCTION matches.check_coach_order();

-- Quem mexe ao vivo assume o banco: as trocas da comissão que ainda não aconteceram são desfeitas, sem volta no tempo (rollback_id nulo).
ALTER TABLE matches.command_void ALTER COLUMN rollback_id DROP NOT NULL;
