-- O que pesa na partida além dos atributos, congelado com a escalação para o replay conferir. Nulo é o neutro do motor (regras 3 em diante).
ALTER TABLE matches.lineup
  ADD COLUMN morale double precision CHECK (morale BETWEEN -1 AND 1),        -- -1 abatido, 0 normal, 1 confiante
  ADD COLUMN condition double precision CHECK (condition BETWEEN 0 AND 1);   -- 0 exausto, 1 descansado
ALTER TABLE matches.match
  ADD COLUMN crowd double precision NOT NULL DEFAULT 0 CHECK (crowd BETWEEN -1 AND 1),  -- 1 casa cheia do mandante, 0 campo neutro, -1 torcida do visitante
  ADD COLUMN var boolean NOT NULL DEFAULT false;                             -- árbitro de vídeo, conforme o regulamento
-- Torcida e VAR também são configuração: não mudam depois de criada a partida.
CREATE OR REPLACE FUNCTION matches.protect_match() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.status <> 'live' THEN
    RAISE EXCEPTION 'match % is closed', OLD.id USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF (NEW.id, NEW.fixture_id, NEW.engine_rules_version, NEW.seed, NEW.half_seconds, NEW.max_substitutions, NEW.pitch_length_m, NEW.pitch_width_m, NEW.surface, NEW.crowd, NEW.var)
     IS DISTINCT FROM (OLD.id, OLD.fixture_id, OLD.engine_rules_version, OLD.seed, OLD.half_seconds, OLD.max_substitutions, OLD.pitch_length_m, OLD.pitch_width_m, OLD.surface, OLD.crowd, OLD.var) THEN
    RAISE EXCEPTION 'setup of match % is immutable', OLD.id USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END $$;
