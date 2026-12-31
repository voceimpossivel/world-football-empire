-- Quem pede "só o resultado" não espera a partida ao vivo: vale para o dia do mundo guardado aqui, e vence sozinho quando ele passa.
ALTER TABLE permissions.world_member ADD COLUMN results_only date;
