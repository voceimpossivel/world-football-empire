-- Observação que segue sozinha: o clube liga uma vez e a cobrança segue a cada período, até parar, o caixa não cobrir ou a faixa chegar ao mínimo.
CREATE TABLE academy.potential_watch_standing (
  universe_id bigint NOT NULL REFERENCES world.universe,
  club_id bigint NOT NULL REFERENCES clubs.club,
  player_id bigint NOT NULL REFERENCES players.player,
  active boolean NOT NULL,
  since date NOT NULL,
  PRIMARY KEY (club_id, player_id)
);
