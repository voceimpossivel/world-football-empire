-- O que pesa na partida além dos atributos, congelado com a escalação para o replay conferir. Nulo é o neutro do motor (regras 3 em diante).
ALTER TABLE matches.lineup
  ADD COLUMN morale double precision CHECK (morale BETWEEN -1 AND 1),        -- -1 abatido, 0 normal, 1 confiante
  ADD COLUMN condition double precision CHECK (condition BETWEEN 0 AND 1);   -- 0 exausto, 1 descansado
ALTER TABLE matches.match
  ADD COLUMN crowd double precision CHECK (crowd BETWEEN -1 AND 1),          -- 1 casa cheia do mandante, 0 campo neutro, -1 torcida do visitante
  ADD COLUMN var boolean NOT NULL DEFAULT false;                             -- árbitro de vídeo, conforme o regulamento
