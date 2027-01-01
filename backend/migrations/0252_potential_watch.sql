-- Observação paga do potencial de um garoto: cada linha é um período comprado por um clube.
CREATE TABLE academy.potential_watch (
  universe_id bigint NOT NULL REFERENCES world.universe,
  club_id bigint NOT NULL REFERENCES clubs.club,
  player_id bigint NOT NULL REFERENCES players.player,
  started_on date NOT NULL,
  ends_on date NOT NULL CHECK (ends_on > started_on),
  cost_cents bigint NOT NULL CHECK (cost_cents >= 0),
  PRIMARY KEY (club_id, player_id, started_on)
);
