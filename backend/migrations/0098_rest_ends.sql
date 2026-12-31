-- Marca o plano que o próprio jogo gravou para tirar o atleta do descanso, para o boletim avisar.
ALTER TABLE academy.athlete_plan ADD COLUMN ended boolean NOT NULL DEFAULT false;
