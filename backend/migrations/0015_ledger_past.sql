-- ===== o passado de um universo importado =====
-- O início e o pico de um aperto dependem de como os lançamentos foram agrupados em comandos, e o razão não guarda isso: ao trazer um
-- universo de outra instalação, o período precisa vir pronto. Só é aceito na transação que cria o clube e antes do primeiro lançamento dele.
-- Os lançamentos entram depois e o gatilho do razão confere: dívida quitada fecha o período, dívida sem período abre outro.
CREATE OR REPLACE FUNCTION finance.only_by_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF pg_trigger_depth() < 2 AND NOT (TG_OP = 'INSERT'
    AND EXISTS (SELECT 1 FROM clubs.club WHERE id = NEW.club_id AND xmin = pg_current_xact_id()::xid)
    AND NOT EXISTS (SELECT 1 FROM finance.transaction WHERE club_id = NEW.club_id)) THEN
    RAISE EXCEPTION 'distress follows finance.entry' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END;
END $$;
