-- Campeonato que o mundo pega no meio: os placares anteriores à fundação e a tabela do que falta, com os clubes pela força no torneio.
-- Só o começo da edição grava; depois dos sorteios nada muda.
ALTER TABLE competitions.edition ADD COLUMN opening jsonb CHECK (opening IS NULL OR (regulation_id IS NOT NULL AND jsonb_typeof(opening->'played') = 'array' AND jsonb_typeof(opening->'rounds') = 'array'));

-- Mata-mata que só decide quem joga a primeira divisão: ganhar não é título, não paga prêmio de copa nem vira notícia de campeão.
ALTER TABLE competitions.competition ADD COLUMN decider boolean NOT NULL DEFAULT false;
