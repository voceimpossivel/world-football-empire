-- ===== vestiário: insatisfação que cresce por semanas, brigas e o que a pessoa faz a respeito. Só no profissional de clube de pessoa. =====
-- Uma linha por semana em que há queixa. heat: de 1 a 100. stage: o que ele deixa transparecer; causes: do que mais pesou ao que menos pesou.
CREATE TABLE squad.unrest (
  universe_id bigint NOT NULL, club_id bigint NOT NULL, player_id bigint NOT NULL,
  week date NOT NULL CHECK (extract(isodow FROM week) = 1),
  heat smallint NOT NULL CHECK (heat BETWEEN 1 AND 100),
  stage text NOT NULL CHECK (stage IN ('calm', 'complains', 'wants_out')),
  causes text[] NOT NULL CHECK (causes <@ ARRAY['minutes', 'promise', 'offer', 'wage', 'ambition', 'exit', 'sidelined']),
  PRIMARY KEY (club_id, player_id, week),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id)
);
-- O clube prometeu deixá-lo sair. Vale até until; se ele ainda estiver no clube depois disso, a promessa foi quebrada.
CREATE TABLE squad.exit_promise (
  universe_id bigint NOT NULL, club_id bigint NOT NULL, player_id bigint NOT NULL,
  made_on date NOT NULL, until date NOT NULL CHECK (until > made_on),
  PRIMARY KEY (club_id, player_id, made_on),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id)
);
-- Desentendimento sorteado pelo jogo. other_id nulo: foi com o treinador.
CREATE TABLE squad.quarrel (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL, club_id bigint NOT NULL, player_id bigint NOT NULL, other_id bigint, happened_on date NOT NULL,
  CHECK (player_id <> other_id), UNIQUE (club_id, happened_on),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id),
  FOREIGN KEY (universe_id, other_id) REFERENCES players.player (universe_id, id)
);
-- A resposta da pessoa, uma por briga. blamed_id: quem levou a multa, que sai do salário e fica com o clube.
CREATE TABLE squad.quarrel_ruling (
  quarrel_id bigint PRIMARY KEY REFERENCES squad.quarrel,
  ruled_on date NOT NULL, kind text NOT NULL CHECK (kind IN ('mediate', 'fine')),
  worked boolean CHECK ((kind = 'mediate') = (worked IS NOT NULL)),
  blamed_id bigint REFERENCES players.player, fine_cents bigint CHECK (fine_cents > 0),
  CHECK ((kind = 'fine') = (blamed_id IS NOT NULL) AND (blamed_id IS NULL) = (fine_cents IS NULL))
);
CREATE FUNCTION squad.check_quarrel_ruling() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM squad.quarrel q WHERE q.id = NEW.quarrel_id AND NEW.ruled_on >= q.happened_on AND (NEW.blamed_id IS NULL OR NEW.blamed_id = q.player_id OR NEW.blamed_id = q.other_id)) THEN
    RAISE EXCEPTION 'ruling does not match quarrel %', NEW.quarrel_id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_quarrel_ruling BEFORE INSERT ON squad.quarrel_ruling FOR EACH ROW EXECUTE FUNCTION squad.check_quarrel_ruling();
-- Afastado: treina, mas não é escalado. O período acaba antes quando a pessoa o reintegra.
CREATE TABLE squad.sideline (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL, club_id bigint NOT NULL, player_id bigint NOT NULL, period daterange NOT NULL CHECK (NOT lower_inf(period) AND NOT upper_inf(period)),
  EXCLUDE USING gist (player_id WITH =, period WITH &&),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id)
);
CREATE INDEX sideline_club ON squad.sideline (club_id);
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['squad.unrest', 'squad.exit_promise', 'squad.quarrel', 'squad.quarrel_ruling'] LOOP
    EXECUTE format('CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION platform.forbid_change()', t);
    EXECUTE format('CREATE TRIGGER no_truncate BEFORE TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change()', t);
  END LOOP;
END $$;
