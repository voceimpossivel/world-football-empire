-- O dono prometeu contratar reforço a quem, no último ano, cobra um time melhor. bar: o nível que o reforço precisa ter.
CREATE TABLE squad.signing_promise (
  universe_id bigint NOT NULL, club_id bigint NOT NULL, player_id bigint NOT NULL,
  made_on date NOT NULL, until date NOT NULL CHECK (until > made_on),
  bar double precision NOT NULL,
  PRIMARY KEY (club_id, player_id, made_on),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id)
);
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON squad.signing_promise FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON squad.signing_promise FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change();
