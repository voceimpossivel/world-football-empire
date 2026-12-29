-- Lances já mostrados de uma partida em andamento, gravados junto com cada checkpoint: quem retoma a partida a partir dele
-- ainda sabe contar o começo a quem chega. Provisório como o checkpoint; a súmula oficial é matches.match_event.
CREATE TABLE matches.live_event (
  match_id bigint NOT NULL REFERENCES matches.match,
  ordinal int NOT NULL CHECK (ordinal >= 0),
  checkpoint_tick bigint NOT NULL CHECK (checkpoint_tick > 0),
  tick bigint NOT NULL, type text NOT NULL, team smallint NOT NULL CHECK (team IN (-1, 0, 1)), seq int NOT NULL, detail text NOT NULL,
  PRIMARY KEY (match_id, ordinal)
);
