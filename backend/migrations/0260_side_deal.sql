-- Propina de fora numa contratação difícil: o empresário do atleta pede comissão por fora para o clube assinar.
-- Uma proposta aberta por clube e atleta. Aceitar paga e arrisca a checagem; recusar volta à negociação normal;
-- denunciar fecha a porta com o empresário para esse clube por um ano e sobe a torcida.
CREATE TABLE transfers.side_deal (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL,
  club_id bigint NOT NULL,
  player_id bigint NOT NULL,
  state text NOT NULL CHECK (state IN ('open', 'accepted', 'refused', 'reported', 'expired', 'closed', 'sanctioned')),
  offered_on date NOT NULL,
  decided_on date,
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  ban_until date,
  fans_gain smallint NOT NULL DEFAULT 0 CHECK (fans_gain BETWEEN 0 AND 20),  -- pontos de torcida ao denunciar; a torcida lê daqui
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id)
);
CREATE UNIQUE INDEX side_deal_open ON transfers.side_deal (club_id, player_id) WHERE state = 'open';
CREATE INDEX side_deal_universe ON transfers.side_deal (universe_id);
