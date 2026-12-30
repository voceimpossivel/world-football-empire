-- Piso do campo: grama ou sintético. A partida guarda o piso em que foi jogada (matches.match.surface).
ALTER TABLE infrastructure.stadium ADD COLUMN surface text NOT NULL DEFAULT 'grass' CHECK (surface IN ('grass', 'synthetic'));
