-- Proposta de fatia entre dois clubes de pessoas: um propõe, o outro aceita ou recusa. from é quem propõe; action é vista por ele.
CREATE TABLE transfers.stake_offer (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL, player_id bigint NOT NULL, from_club_id bigint NOT NULL, to_club_id bigint NOT NULL,
  action text NOT NULL CHECK (action IN ('sell', 'buy_back', 'buy', 'sell_back')), pct smallint NOT NULL CHECK (pct BETWEEN 1 AND 50),
  price_cents bigint NOT NULL CHECK (price_cents > 0), made_on date NOT NULL, expires_on date NOT NULL,
  -- Hora de verdade: entre pessoas a proposta dura ao menos um dia de relógio, mesmo com o mundo andando depressa.
  person_at timestamptz NOT NULL DEFAULT now(),
  state text NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'accepted', 'rejected', 'withdrawn')), closed_on date,
  CHECK (from_club_id <> to_club_id), CHECK ((state = 'open') = (closed_on IS NULL)),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id),
  FOREIGN KEY (universe_id, from_club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, to_club_id) REFERENCES clubs.club (universe_id, id)
);
CREATE UNIQUE INDEX stake_offer_open ON transfers.stake_offer (player_id, from_club_id, to_club_id) WHERE state = 'open';
CREATE INDEX stake_offer_to ON transfers.stake_offer (to_club_id) WHERE state = 'open';
