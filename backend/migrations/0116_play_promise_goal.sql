-- A promessa de mais jogos passa a ter meta: a parte dos jogos do período em que o atleta precisa entrar. Vale também para a reserva.
ALTER TABLE squad.play_promise ADD COLUMN share numeric(3,2) NOT NULL DEFAULT 0.3 CHECK (share > 0 AND share <= 1);
