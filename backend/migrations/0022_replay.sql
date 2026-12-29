-- Pontos de partida para o replay. Tudo aqui é refeito a partir do registro: pode ser apagado a qualquer momento.
CREATE TABLE matches.replay_cache (
  match_id bigint PRIMARY KEY REFERENCES matches.match,
  built_at timestamptz NOT NULL DEFAULT now(),
  last_used_on date NOT NULL DEFAULT current_date
);
CREATE INDEX replay_cache_unused ON matches.replay_cache (last_used_on);
CREATE TABLE matches.replay_keyframe (
  match_id bigint NOT NULL REFERENCES matches.replay_cache ON DELETE CASCADE,
  tick int NOT NULL CHECK (tick > 0),
  hash text NOT NULL,
  state bytea NOT NULL,
  PRIMARY KEY (match_id, tick)
);
