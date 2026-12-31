-- Pausas pedidas pelos técnicos num jogo entre duas pessoas: quantas cada lado já usou e quem está com o jogo parado.
ALTER TABLE matches.live ADD COLUMN home_time_outs smallint NOT NULL DEFAULT 0, ADD COLUMN away_time_outs smallint NOT NULL DEFAULT 0, ADD COLUMN time_out_side smallint;
