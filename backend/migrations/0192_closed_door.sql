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
