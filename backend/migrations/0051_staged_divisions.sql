-- Uma divisão nacional pode ser um torneio em fases: no Brasil, as Séries B, C e D têm grupos ou mata-mata. Copa continua sem divisão.
ALTER TABLE competitions.competition DROP CONSTRAINT cup_has_no_tier, ADD CONSTRAINT cup_has_no_tier CHECK (format <> 'cup' OR tier IS NULL);
DROP INDEX competitions.one_league_per_tier;
CREATE UNIQUE INDEX one_league_per_tier ON competitions.competition (universe_id, country_id, category, tier) WHERE tier IS NOT NULL;

CREATE OR REPLACE FUNCTION competitions.check_entry() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE e record; places int; target bigint := CASE TG_OP WHEN 'DELETE' THEN OLD.edition_id ELSE NEW.edition_id END;
BEGIN
  IF TG_OP = 'UPDATE' THEN RAISE EXCEPTION 'entries are replaced, not changed' USING ERRCODE = 'integrity_constraint_violation'; END IF;
  -- O bloqueio impede inscrever enquanto outra transação sorteia os jogos.
  SELECT d.entrants, d.season, d.state, c.format, c.tier, r.body INTO e FROM competitions.edition d JOIN competitions.competition c ON c.id = d.competition_id
    LEFT JOIN competitions.regulation r ON r.id = d.regulation_id WHERE d.id = target FOR SHARE OF d;
  IF e.entrants IS NOT NULL AND (e.format <> 'staged' OR TG_OP = 'DELETE' OR e.state = 'finished') THEN
    RAISE EXCEPTION 'entries of edition % are closed', target USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF (e.format = 'staged') <> (NEW.pool IS NOT NULL) THEN RAISE EXCEPTION 'pool belongs to staged competitions' USING ERRCODE = 'integrity_constraint_violation'; END IF;
  IF NEW.pool IS NOT NULL THEN
    places := (e.body->'pools'->>NEW.pool)::int;
    IF places IS NULL OR (SELECT count(*) FROM competitions.entry WHERE edition_id = target AND pool = NEW.pool) >= places THEN
      RAISE EXCEPTION 'no place left in pool % of edition %', NEW.pool, target USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  END IF;
  NEW.league_season := CASE WHEN e.tier IS NOT NULL THEN e.season END;  -- tier só existe em divisão
  RETURN NEW;
END $$;
