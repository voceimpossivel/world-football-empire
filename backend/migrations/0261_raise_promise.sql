-- Promessa de aumento com prazo (30, 60 ou 90 dias): o atleta que pede aumento recebe o valor pedido a partir de uma data. Uma por atleta por temporada.
CREATE TABLE squad.raise_promise (
  universe_id bigint NOT NULL, club_id bigint NOT NULL, player_id bigint NOT NULL,
  made_on date NOT NULL, until date NOT NULL CHECK (until > made_on),
  wage_cents_month bigint NOT NULL CHECK (wage_cents_month > 0),
  PRIMARY KEY (club_id, player_id, made_on),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id)
);
DO $$ BEGIN
  EXECUTE 'CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON squad.raise_promise FOR EACH ROW EXECUTE FUNCTION platform.forbid_change()';
  EXECUTE 'CREATE TRIGGER no_truncate BEFORE TRUNCATE ON squad.raise_promise FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change()';
END $$;
