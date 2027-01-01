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

-- Regra do teto: 0 para os tetos já sorteados antes da faixa de observação (mundos existentes), 1 para os novos.
ALTER TABLE academy.growth_ceiling ADD COLUMN rule smallint NOT NULL DEFAULT 0 CHECK (rule IN (0, 1));

-- Faixa inicial, gravada na primeira compra de cada clube e garoto: não muda depois.
ALTER TABLE academy.potential_watch ADD COLUMN first_low smallint, ADD COLUMN first_high smallint;
