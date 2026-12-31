-- Mundo com partida resumida: jogo sem clube de gente sai por um cálculo curto, fora do motor. Desligado, todos os jogos rodam no motor.
ALTER TABLE world.universe ADD COLUMN summary_matches boolean NOT NULL DEFAULT false;
