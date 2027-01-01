-- Intervalo entre duas pessoas: quem já disse pronto (bit 1 mandante, bit 2 visitante); nulo fora dessa parada.
ALTER TABLE matches.live ADD COLUMN ready smallint;
