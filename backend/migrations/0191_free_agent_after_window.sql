-- Quem já estava sem contrato quando a última janela do país fechou pode assinar fora dela (Fifa, RSTP art. 6.3.b).
-- O prazo de inscrição de cada campeonato continua valendo à parte.
CREATE OR REPLACE FUNCTION transfers.check_free_agent() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE closed date; y int := extract(year FROM NEW.made_on); md text := to_char(NEW.made_on, 'MM-DD');
BEGIN
  IF clubs.created_now(NEW.club_id) OR transfers.window_open(NEW.universe_id, NEW.club_id, NULL, NEW.made_on) THEN RETURN NEW; END IF;
  WITH own AS (SELECT w.closes FROM transfers.country_window w JOIN clubs.club c ON c.universe_id = w.universe_id AND c.country_id = w.country_id WHERE w.universe_id = NEW.universe_id AND c.id = NEW.club_id),
       used AS (SELECT closes FROM own UNION ALL SELECT s.closes FROM transfers.season_window s WHERE s.universe_id = NEW.universe_id AND NOT EXISTS (SELECT 1 FROM own))
  SELECT max(((CASE WHEN closes < md THEN y ELSE y - 1 END)::text || '-' || closes)::date) INTO closed FROM used;
  IF closed IS NULL OR EXISTS (SELECT 1 FROM contracts.contract k WHERE k.player_id = NEW.player_id AND upper(k.period) > closed + 1) THEN
    RAISE EXCEPTION 'the transfer window is closed' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
