-- Velocidade pedida com a partida andando (mundo solo). matches.kickoff não muda: vale o que está aqui, se houver.
ALTER TABLE matches.live ADD COLUMN speed int CHECK (speed > 0);
