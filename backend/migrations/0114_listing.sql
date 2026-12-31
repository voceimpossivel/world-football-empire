-- Atleta que a pessoa pôs à venda, ou tirou. Vale a última linha.
CREATE TABLE transfers.listing (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL, club_id bigint NOT NULL, player_id bigint NOT NULL,
  made_on date NOT NULL, listed boolean NOT NULL,
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id)
);
CREATE INDEX listing_club ON transfers.listing (club_id, player_id, id);
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON transfers.listing FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON transfers.listing FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change();
