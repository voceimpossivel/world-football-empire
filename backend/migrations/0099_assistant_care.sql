-- "O auxiliar cuida de descanso e carga": a equipe que ligou e os planos que ele gravou, para o boletim contar e para desfazer ao desligar.
CREATE TABLE squad.assistant_care (
  universe_id bigint NOT NULL, team_id bigint PRIMARY KEY,
  FOREIGN KEY (universe_id, team_id) REFERENCES clubs.team (universe_id, id)
);
ALTER TABLE academy.athlete_plan ADD COLUMN by_assistant boolean NOT NULL DEFAULT false;
