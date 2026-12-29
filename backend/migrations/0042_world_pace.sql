-- ===== ritmo do mundo =====
-- Quando cada universo anda, em tempo real. Decide só a hora, nunca o resultado. Sem linha aqui, o universo só anda por comando.
CREATE TABLE world.pace (
  universe_id bigint PRIMARY KEY REFERENCES world.universe,
  day_seconds int NOT NULL CHECK (day_seconds BETWEEN 1 AND 604800),
  -- Contados do começo do dia: quando as escalações fecham, e os horários das partidas ao vivo.
  lineup_seconds int NOT NULL CHECK (lineup_seconds >= 0),
  kickoff_seconds int[] NOT NULL,
  speed smallint NOT NULL CHECK (speed IN (1, 2, 4, 8)),
  paused boolean NOT NULL DEFAULT false,
  day_starts_at timestamptz NOT NULL,     -- começo, em tempo real, do dia corrente do universo
  opened_day date,                        -- último dia com as partidas criadas; igual ao dia corrente: escalações fechadas
  failures int NOT NULL DEFAULT 0 CHECK (failures >= 0), last_error text CHECK (length(last_error) <= 500), retry_at timestamptz,
  CHECK (cardinality(kickoff_seconds) BETWEEN 1 AND 4 AND array_position(kickoff_seconds, NULL) IS NULL),
  CHECK (lineup_seconds <= kickoff_seconds[1] AND kickoff_seconds[cardinality(kickoff_seconds)] < day_seconds),
  CHECK (kickoff_seconds[1] < coalesce(kickoff_seconds[2], 2147483647) AND coalesce(kickoff_seconds[2], 0) < coalesce(kickoff_seconds[3], 2147483647)
    AND coalesce(kickoff_seconds[3], 0) < coalesce(kickoff_seconds[4], 2147483647))
);

-- Partida do calendário com hora marcada, para ser jogada ao vivo. Hora e velocidade são combinadas antes e não mudam mais.
CREATE TABLE matches.kickoff (
  match_id bigint PRIMARY KEY REFERENCES matches.match,
  kickoff_at timestamptz NOT NULL,
  speed smallint NOT NULL CHECK (speed IN (1, 2, 4, 8)),
  deadline_at timestamptz NOT NULL,       -- passou disso sem terminar: o motor a conclui com as ordens já registradas
  CHECK (deadline_at > kickoff_at)
);
CREATE TRIGGER live_only BEFORE INSERT ON matches.kickoff FOR EACH ROW EXECUTE FUNCTION matches.require_live();
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON matches.kickoff FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON matches.kickoff FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change();
