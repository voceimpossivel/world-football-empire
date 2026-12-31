-- Prometer mais jogos a quem reclama de ficar de fora. Vale até until; se ele continuar sem jogar depois disso, a promessa foi quebrada.
CREATE TABLE squad.play_promise (
  universe_id bigint NOT NULL, club_id bigint NOT NULL, player_id bigint NOT NULL,
  made_on date NOT NULL, until date NOT NULL CHECK (until > made_on),
  PRIMARY KEY (club_id, player_id, made_on),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id)
);
-- Multa por forçar a saída. worked: ele baixou a cabeça, ou voltou-se contra o clube.
CREATE TABLE squad.outburst_fine (
  universe_id bigint NOT NULL, club_id bigint NOT NULL, player_id bigint NOT NULL,
  happened_on date NOT NULL, fined_on date NOT NULL CHECK (fined_on >= happened_on), fine_cents bigint NOT NULL CHECK (fine_cents > 0), worked boolean NOT NULL,
  PRIMARY KEY (club_id, player_id, happened_on),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id)
);
ALTER TABLE squad.unrest DROP CONSTRAINT unrest_causes;
ALTER TABLE squad.unrest ADD CONSTRAINT unrest_causes CHECK (causes <@ ARRAY['minutes', 'promise', 'offer', 'wage', 'ambition', 'exit', 'sidelined', 'raise', 'fined']);
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['squad.play_promise', 'squad.outburst_fine'] LOOP
    EXECUTE format('CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION platform.forbid_change()', t);
    EXECUTE format('CREATE TRIGGER no_truncate BEFORE TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change()', t);
  END LOOP;
END $$;
