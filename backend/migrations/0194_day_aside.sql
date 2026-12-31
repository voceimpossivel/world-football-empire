-- O último dia em que o mundo fechou deixando uma decisão da inteligência artificial de lado, para o anfitrião saber.
ALTER TABLE world.pace ADD COLUMN aside_day date, ADD COLUMN failed_part text CHECK (failed_part IN ('games', 'money', 'unrest', 'loans', 'news'));

-- A decisão de quem foi procurado só pode ser adiada: quando ela falha, o dia fecha e ele decide no dia seguinte. Nada mais muda.
CREATE FUNCTION transfers.approach_only_waits() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.decides_on > OLD.decides_on AND (to_jsonb(NEW) - 'decides_on') = (to_jsonb(OLD) - 'decides_on') THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'transfers.approach is append-only' USING ERRCODE = 'integrity_constraint_violation';
END $$;
DROP TRIGGER append_only ON transfers.approach;
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON transfers.approach FOR EACH ROW EXECUTE FUNCTION transfers.approach_only_waits();
