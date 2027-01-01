-- Propina de fora: empresário de um dirigente oferece comissão por fora numa contratação. Uma proposta por contratação.
CREATE TABLE executives.offer (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL,
  club_id bigint NOT NULL,
  executive_id bigint NOT NULL REFERENCES executives.executive (id),
  state text NOT NULL CHECK (state IN ('open', 'accepted', 'refused', 'reported', 'expired', 'closed', 'sanctioned')),
  offered_on date NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  decided_on date,
  ban_until date,
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id)
);
CREATE INDEX offer_club ON executives.offer (club_id, state);
