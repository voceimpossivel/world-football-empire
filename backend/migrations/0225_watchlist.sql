-- Atletas que o clube acompanha, e o que mudou com cada um desde então.
CREATE TABLE transfers.watch (
  universe_id bigint NOT NULL, club_id bigint NOT NULL, player_id bigint NOT NULL,
  added_on date NOT NULL,
  -- O retrato da última conferência: é contra ele que se percebe a mudança.
  listed boolean NOT NULL, last_year boolean NOT NULL, offered boolean NOT NULL, guide_cents bigint,
  PRIMARY KEY (club_id, player_id),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id)
);
CREATE INDEX watch_universe ON transfers.watch (universe_id);
CREATE TABLE transfers.watch_change (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL REFERENCES world.universe (id), club_id bigint NOT NULL, player_id bigint NOT NULL,
  day date NOT NULL, kind text NOT NULL CHECK (kind IN ('listed', 'last_year', 'offer', 'price')),
  from_cents bigint, to_cents bigint,
  FOREIGN KEY (club_id, player_id) REFERENCES transfers.watch (club_id, player_id) ON DELETE CASCADE
);
CREATE INDEX watch_change_club ON transfers.watch_change (club_id, player_id, id);
