-- ===== relógio do mundo =====
-- Origem de todo sorteio do universo. Nulo só em universos criados antes desta migração: esses não avançam sozinhos.
ALTER TABLE world.universe ADD COLUMN seed bigint CHECK (seed >= 0);
CREATE FUNCTION world.protect_clock() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.seed IS NOT NULL AND NEW.seed IS DISTINCT FROM OLD.seed THEN
    RAISE EXCEPTION 'seed of universe % is immutable', OLD.id USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW.current_day NOT IN (OLD.current_day, OLD.current_day + 1) THEN
    RAISE EXCEPTION 'universe % only advances one day at a time', OLD.id USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER protect_clock BEFORE UPDATE ON world.universe FOR EACH ROW EXECUTE FUNCTION world.protect_clock();

-- Atributos técnicos congelados na escalação, de 0 a 1. Todos ou nenhum: o motor de regras 1 não os usa.
ALTER TABLE matches.lineup
  ADD COLUMN strength double precision, ADD COLUMN passing double precision, ADD COLUMN dribbling double precision, ADD COLUMN finishing double precision,
  ADD COLUMN tackling double precision, ADD COLUMN positioning double precision, ADD COLUMN goalkeeping double precision, ADD COLUMN composure double precision,
  ADD COLUMN height_m double precision CHECK (height_m BETWEEN 1.2 AND 2.3),
  ADD CONSTRAINT skills_complete CHECK (num_nonnulls(strength, passing, dribbling, finishing, tackling, positioning, goalkeeping, composure, height_m) IN (0, 9)),
  ADD CONSTRAINT skills_range CHECK (LEAST(strength, passing, dribbling, finishing, tackling, positioning, goalkeeping, composure) >= 0
    AND GREATEST(strength, passing, dribbling, finishing, tackling, positioning, goalkeeping, composure) <= 1);
CREATE INDEX event_by_type ON platform.event (type, position);
