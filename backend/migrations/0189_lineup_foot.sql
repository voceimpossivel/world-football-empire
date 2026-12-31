-- Pé bom com que o atleta entrou na partida (-1 esquerdo, 1 direito; vazio: os dois ou partida antiga). Sem ele o replay sairia diferente do jogo.
ALTER TABLE matches.lineup ADD COLUMN foot smallint CHECK (foot IN (-1, 1));
