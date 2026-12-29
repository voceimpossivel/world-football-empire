-- ===== lesões (medical) =====
-- O motor de partidas não simula lesão. O mundo a decide no fim do dia, pela carga real de jogo ou treino: ela não é um lance da partida.
CREATE SCHEMA medical;
CREATE TABLE medical.injury (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL, player_id bigint NOT NULL,
  origin text NOT NULL CHECK (origin IN ('match', 'training')),
  match_id bigint REFERENCES matches.match,
  type text NOT NULL CHECK (type IN ('muscle_strain', 'bruise', 'ankle_sprain', 'tendon_overload', 'back_pain', 'knee_ligament', 'fracture', 'head_knock')),
  severity text NOT NULL CHECK (severity IN ('mild', 'moderate', 'severe', 'long_term')),
  recurrence boolean NOT NULL,         -- mesma lesão pouco tempo depois da volta
  injured_on date NOT NULL,            -- o primeiro dia fora é o seguinte
  expected_from date NOT NULL, expected_to date NOT NULL,  -- previsão do departamento médico; pode errar para os dois lados
  heals_on date NOT NULL,
  returned_on date,                    -- primeiro dia disponível; nulo enquanto está fora
  CHECK ((origin = 'match') = (match_id IS NOT NULL)),
  CHECK (heals_on >= injured_on + 2 AND expected_from >= injured_on + 2 AND expected_to >= expected_from),
  -- Ninguém volta antes da hora.
  CHECK (returned_on = heals_on),
  -- Uma lesão por vez: a aberta vai até o infinito e barra qualquer outra.
  EXCLUDE USING gist (player_id WITH =, daterange(injured_on, returned_on) WITH &&),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id)
);
COMMENT ON COLUMN medical.injury.heals_on IS 'OCULTO: nunca sai pela API antes da volta. O clube só vê a previsão.';
CREATE INDEX injury_player ON medical.injury (player_id, injured_on);
CREATE INDEX injury_return ON medical.injury (universe_id, returned_on);

-- O histórico não se apaga nem se corrige: a única mudança é marcar a volta, uma vez.
CREATE FUNCTION medical.protect_injury() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.returned_on IS NOT NULL OR to_jsonb(NEW) - 'returned_on' <> to_jsonb(OLD) - 'returned_on' THEN
    RAISE EXCEPTION 'injury % is history', OLD.id USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER protect_injury BEFORE UPDATE OR DELETE ON medical.injury FOR EACH ROW EXECUTE FUNCTION medical.protect_injury();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON medical.injury FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change();

-- Lesionado não entra em escalação de partida, venha ela de onde vier.
CREATE FUNCTION medical.refuse_injured() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p bigint;
BEGIN
  SELECT i.player_id INTO p FROM added a JOIN matches.match m ON m.id = a.match_id JOIN calendar.fixture f ON f.id = m.fixture_id
    JOIN medical.injury i ON i.player_id = a.player_id AND i.injured_on < f.world_day AND (i.returned_on IS NULL OR i.returned_on > f.world_day) LIMIT 1;
  IF FOUND THEN RAISE EXCEPTION 'player % is injured', p USING ERRCODE = 'check_violation'; END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER fit AFTER INSERT ON matches.lineup REFERENCING NEW TABLE AS added FOR EACH STATEMENT EXECUTE FUNCTION medical.refuse_injured();
