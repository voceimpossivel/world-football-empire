-- ===== cartões e suspensões (discipline) =====
-- O cartão nasce na súmula, que é do motor. Aqui fica o que ele causa nos jogos seguintes do mesmo campeonato.
CREATE SCHEMA discipline;

-- Cartões de um atleta em uma partida de campeonato. Amistoso não conta.
CREATE TABLE discipline.booking (
  match_id bigint NOT NULL REFERENCES matches.match,
  player_id bigint NOT NULL,
  universe_id bigint NOT NULL,
  edition_id bigint NOT NULL REFERENCES competitions.edition,
  period smallint NOT NULL CHECK (period >= 0),  -- trecho do campeonato: a contagem de amarelos recomeça a cada um
  yellow boolean NOT NULL,                       -- conta na série; os dois amarelos que viram vermelho não contam
  red boolean NOT NULL,
  PRIMARY KEY (match_id, player_id),
  CHECK (yellow OR red),
  FOREIGN KEY (match_id, player_id) REFERENCES matches.lineup (match_id, player_id),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id)
);
CREATE INDEX booking_count ON discipline.booking (edition_id, player_id, period) WHERE yellow;

-- Um jogo fora por linha. Cumpre-se no jogo seguinte do clube do atleta no mesmo campeonato, mesmo que ele tenha mudado de clube.
CREATE TABLE discipline.suspension (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  match_id bigint NOT NULL,
  player_id bigint NOT NULL,
  cause text NOT NULL CHECK (cause IN ('yellows', 'red')),
  edition_id bigint NOT NULL REFERENCES competitions.edition,
  served_match_id bigint REFERENCES matches.match,  -- nulo: ainda por cumprir
  UNIQUE (match_id, player_id, cause),
  UNIQUE (served_match_id, player_id),
  CHECK (served_match_id <> match_id),
  FOREIGN KEY (match_id, player_id) REFERENCES discipline.booking (match_id, player_id)
);
CREATE INDEX suspension_open ON discipline.suspension (edition_id, player_id) WHERE served_match_id IS NULL;
CREATE INDEX suspension_player ON discipline.suspension (player_id);

-- O histórico não se apaga nem se corrige: a única mudança é marcar o cumprimento, uma vez.
CREATE FUNCTION discipline.protect() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR TG_TABLE_NAME = 'booking' OR to_jsonb(OLD) ->> 'served_match_id' IS NOT NULL
     OR to_jsonb(NEW) - 'served_match_id' <> to_jsonb(OLD) - 'served_match_id' THEN
    RAISE EXCEPTION 'discipline records are history' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER protect BEFORE UPDATE OR DELETE ON discipline.booking FOR EACH ROW EXECUTE FUNCTION discipline.protect();
CREATE TRIGGER protect BEFORE UPDATE OR DELETE ON discipline.suspension FOR EACH ROW EXECUTE FUNCTION discipline.protect();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON discipline.booking FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON discipline.suspension FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change();

-- Suspenso não entra em escalação do mesmo campeonato, venha ela de onde vier.
CREATE FUNCTION discipline.refuse_suspended() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p bigint;
BEGIN
  SELECT s.player_id INTO p FROM added a JOIN matches.match m ON m.id = a.match_id JOIN calendar.fixture f ON f.id = m.fixture_id
    JOIN discipline.suspension s ON s.edition_id = f.edition_id AND s.player_id = a.player_id
    JOIN matches.match om ON om.id = s.match_id JOIN calendar.fixture o ON o.id = om.fixture_id
    WHERE o.world_day < f.world_day AND (s.served_match_id IS NULL OR s.served_match_id = a.match_id) LIMIT 1;
  IF FOUND THEN RAISE EXCEPTION 'player % is suspended', p USING ERRCODE = 'check_violation'; END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER allowed AFTER INSERT ON matches.lineup REFERENCING NEW TABLE AS added FOR EACH STATEMENT EXECUTE FUNCTION discipline.refuse_suspended();
