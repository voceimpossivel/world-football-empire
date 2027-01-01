-- Lesão longa de um atleta acompanhado: quem acompanha é avisado uma vez, quando ela começa.
ALTER TABLE transfers.watch ADD COLUMN long_injury boolean NOT NULL DEFAULT false;
ALTER TABLE transfers.watch_change DROP CONSTRAINT IF EXISTS watch_change_kind_check;
ALTER TABLE transfers.watch_change ADD CONSTRAINT watch_change_kind_check CHECK (kind IN ('listed', 'last_year', 'offer', 'price', 'long_injury'));
