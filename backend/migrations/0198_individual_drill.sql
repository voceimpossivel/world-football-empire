-- Treino individual por atributo: o que cada atleta aprimora além do foco da equipe. Vale do dia indicado até a próxima escolha.
CREATE TABLE academy.drill (
  team_id bigint NOT NULL, universe_id bigint NOT NULL, player_id bigint NOT NULL, starts_on date NOT NULL,
  drill text CHECK (drill IN ('pace', 'acceleration', 'stamina', 'strength', 'passing', 'dribbling', 'finishing', 'tackling', 'positioning', 'goalkeeping', 'composure', 'freeKick', 'penalty')),  -- nulo: parou
  start_value int CHECK (start_value BETWEEN 1 AND 100),  -- quanto valia quando começou
  PRIMARY KEY (team_id, player_id, starts_on),
  FOREIGN KEY (universe_id, team_id) REFERENCES clubs.team (universe_id, id),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id)
);
CREATE INDEX drill_day ON academy.drill (universe_id, starts_on);
-- Bola parada não é atributo da ficha: sai de passe, finalização e frieza, mais o que o treino somou (em milionésimos de ponto).
CREATE TABLE academy.set_piece (
  player_id bigint PRIMARY KEY, universe_id bigint NOT NULL,
  free_kick int NOT NULL DEFAULT 0 CHECK (free_kick >= 0), penalty int NOT NULL DEFAULT 0 CHECK (penalty >= 0),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id)
);
