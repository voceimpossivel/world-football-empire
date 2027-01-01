-- Vendedor que não quer mais ouvir um comprador: nenhuma proposta nova dele até reopens_on. Nasce de uma oferta muito abaixo do valor (clube da IA)
-- ou da escolha de quem recusa (clube de pessoa). Conversa já aberta segue.
CREATE TABLE transfers.closed_door (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL, seller_club_id bigint NOT NULL, buyer_club_id bigint NOT NULL,
  negotiation_id bigint NOT NULL, closed_on date NOT NULL, reopens_on date NOT NULL,
  CHECK (seller_club_id <> buyer_club_id), CHECK (reopens_on > closed_on),
  FOREIGN KEY (universe_id, seller_club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, buyer_club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, negotiation_id) REFERENCES transfers.negotiation (universe_id, id)
);
CREATE INDEX closed_door_buyer ON transfers.closed_door (buyer_club_id, reopens_on);
CREATE INDEX closed_door_universe ON transfers.closed_door (universe_id, reopens_on);
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON transfers.closed_door FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON transfers.closed_door FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change();

-- Entre duas pessoas, nada vence em menos de um dia de relógio de verdade: com o mundo andando a cada poucos minutos, o amigo perderia a proposta
-- dormindo. person_at é a hora do último passo de uma pessoa; nulo quando um dos lados é da IA, e aí vale só o dia do mundo.
ALTER TABLE transfers.negotiation ADD COLUMN person_at timestamptz;
ALTER TABLE transfers.loan_request ADD COLUMN person_at timestamptz;
ALTER TABLE transfers.closed_door ADD COLUMN person_at timestamptz;
CREATE FUNCTION transfers.stamp_person() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Na inclusão, um valor já trazido (mundo importado) fica como veio.
  IF (TG_OP = 'UPDATE' OR NEW.person_at IS NULL) AND (SELECT count(*) FROM clubs.club
      WHERE id IN ((to_jsonb(NEW) ->> TG_ARGV[0])::bigint, (to_jsonb(NEW) ->> TG_ARGV[1])::bigint) AND control = 'human') = 2 THEN
    NEW.person_at := now();
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER stamp_person BEFORE INSERT ON transfers.negotiation FOR EACH ROW EXECUTE FUNCTION transfers.stamp_person('seller_club_id', 'buyer_club_id');
-- Na conversa, só a jogada de um clube renova o prazo (quem passa a vez), não o fecho.
CREATE TRIGGER stamp_person_turn BEFORE UPDATE ON transfers.negotiation FOR EACH ROW WHEN (NEW.state = 'open' AND NEW.awaiting IS DISTINCT FROM OLD.awaiting)
  EXECUTE FUNCTION transfers.stamp_person('seller_club_id', 'buyer_club_id');
CREATE TRIGGER stamp_person BEFORE INSERT ON transfers.loan_request FOR EACH ROW EXECUTE FUNCTION transfers.stamp_person('owner_club_id', 'host_club_id');
CREATE TRIGGER stamp_person BEFORE INSERT ON transfers.closed_door FOR EACH ROW EXECUTE FUNCTION transfers.stamp_person('seller_club_id', 'buyer_club_id');
