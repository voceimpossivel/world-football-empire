-- Ordem que só vale se o jogo estiver assim para a equipe quando chegar a hora (regras 4 do motor em diante):
-- 0 sempre, 1 perdendo, 2 empatando, 3 vencendo, 4 perdendo por dois ou mais, 5 vencendo por dois ou mais, 6 com menos atletas, 7 com mais.
ALTER TABLE matches.command ADD COLUMN only_when smallint NOT NULL DEFAULT 0 CHECK (only_when BETWEEN 0 AND 7);
