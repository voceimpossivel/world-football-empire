-- Proposta à família de um garoto em formação (14 e 15 anos): trazer de outro clube, ou cuidar de quem já é da casa.
CREATE TABLE academy.family_offer (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL REFERENCES world.universe,
  player_id bigint NOT NULL REFERENCES players.player,
  club_id bigint NOT NULL REFERENCES clubs.club,
  from_club_id bigint NOT NULL REFERENCES clubs.club,
  made_on date NOT NULL, decide_on date NOT NULL CHECK (decide_on >= made_on),
  season smallint NOT NULL,
  items text[] NOT NULL CHECK (cardinality(items) > 0 AND items <@ ARRAY['job', 'housing', 'school', 'health']),
  outcome text NOT NULL CHECK (outcome IN ('pending', 'accepted', 'refused', 'kept', 'lapsed')),
  reason text CHECK (reason IN ('home', 'smaller_club', 'little_playing', 'current_club_care')),
  compensation_cents bigint NOT NULL CHECK (compensation_cents >= 0),
  benefits_cents bigint NOT NULL CHECK (benefits_cents >= 0),
  CHECK ((outcome = 'kept') = (club_id = from_club_id)),
  UNIQUE (club_id, player_id, season)
);
CREATE INDEX family_offer_player ON academy.family_offer (player_id);
CREATE INDEX family_offer_from ON academy.family_offer (from_club_id, season);
CREATE INDEX family_offer_pending ON academy.family_offer (universe_id, decide_on) WHERE outcome = 'pending';
