-- Clubes da IA também escolhem o investimento na base, na virada do ano. A escolha passa a viajar com o universo: numa importação, o clube acabou de
-- ser criado e o passado dele entra pronto. Fora disso segue valendo que só o futuro muda.
CREATE OR REPLACE FUNCTION academy.protect_investment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' AND clubs.created_now(NEW.club_id) THEN RETURN NEW; END IF;
  IF TG_OP <> 'INSERT' AND OLD.starts_on <= (SELECT current_day FROM world.universe WHERE id = OLD.universe_id)
     OR TG_OP = 'INSERT' AND NEW.starts_on <= (SELECT current_day FROM world.universe WHERE id = NEW.universe_id)
     OR TG_OP = 'UPDATE' AND (NEW.club_id, NEW.starts_on) <> (OLD.club_id, OLD.starts_on) THEN
    RAISE EXCEPTION 'academy investment only changes from next month on' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END;
END $$;
