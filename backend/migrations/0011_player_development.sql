-- ===== evolução e condição dos atletas (academy) =====
-- Até onde cada universo já foi processado. Linha única por universo: é a trava e a chave de idempotência.
CREATE TABLE academy.clock (
  universe_id bigint PRIMARY KEY REFERENCES world.universe,
  last_day date,                                               -- último dia com condição calculada
  last_week date CHECK (extract(isodow FROM last_week) = 1)     -- segunda-feira da última semana aplicada
);
-- Só anda para a frente e um passo por vez: nada é aplicado duas vezes nem pulado, mesmo por engano do código.
CREATE FUNCTION academy.protect_clock() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR NEW.universe_id <> OLD.universe_id
     OR (OLD.last_day IS NOT NULL AND (NEW.last_day IS NULL OR NEW.last_day NOT IN (OLD.last_day, OLD.last_day + 1)))
     OR (OLD.last_week IS NOT NULL AND (NEW.last_week IS NULL OR NEW.last_week NOT IN (OLD.last_week, OLD.last_week + 7))) THEN
    RAISE EXCEPTION 'development clock of universe % only advances one step', OLD.universe_id USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER protect_clock BEFORE UPDATE OR DELETE ON academy.clock FOR EACH ROW EXECUTE FUNCTION academy.protect_clock();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON academy.clock FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change();

CREATE TABLE academy.growth_profile (
  player_id bigint PRIMARY KEY, universe_id bigint NOT NULL,
  seed bigint NOT NULL CHECK (seed BETWEEN 0 AND 9007199254740991),
  goalkeeper boolean NOT NULL,
  starts_on date NOT NULL,  -- a primeira semana que conta é a que começa neste dia ou depois
  maturation_days smallint NOT NULL, learning_days smallint NOT NULL,
  physical smallint NOT NULL CHECK (physical > 0), technical smallint NOT NULL CHECK (technical > 0), mental smallint NOT NULL CHECK (mental > 0),
  longevity smallint NOT NULL CHECK (longevity > 0),
  UNIQUE (universe_id, player_id),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id)
);
COMMENT ON TABLE academy.growth_profile IS 'OCULTO: nunca sai pela API. São ritmos individuais, não um teto nem um potencial real.';
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON academy.growth_profile FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON academy.growth_profile FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change();

-- Progresso que ainda não completou um ponto, em milionésimos. Valor exato = atributo inteiro + resto / 1000000.
CREATE TABLE academy.progress (
  player_id bigint PRIMARY KEY, universe_id bigint NOT NULL,
  pace int NOT NULL DEFAULT 0, acceleration int NOT NULL DEFAULT 0, stamina int NOT NULL DEFAULT 0, strength int NOT NULL DEFAULT 0,
  passing int NOT NULL DEFAULT 0, dribbling int NOT NULL DEFAULT 0, finishing int NOT NULL DEFAULT 0, tackling int NOT NULL DEFAULT 0,
  positioning int NOT NULL DEFAULT 0, goalkeeping int NOT NULL DEFAULT 0, composure int NOT NULL DEFAULT 0,
  FOREIGN KEY (universe_id, player_id) REFERENCES academy.growth_profile (universe_id, player_id),
  CHECK (LEAST(pace, acceleration, stamina, strength, passing, dribbling, finishing, tackling, positioning, goalkeeping, composure) > -1000000
     AND GREATEST(pace, acceleration, stamina, strength, passing, dribbling, finishing, tackling, positioning, goalkeeping, composure) < 1000000)
) WITH (fillfactor = 50);  -- reescrita inteira toda semana: a folga evita mexer no índice

CREATE TABLE academy.condition (
  player_id bigint PRIMARY KEY, universe_id bigint NOT NULL,
  fatigue smallint NOT NULL DEFAULT 0 CHECK (fatigue BETWEEN 0 AND 10000),  -- condição = 1 - fatigue / 10000
  FOREIGN KEY (universe_id, player_id) REFERENCES academy.growth_profile (universe_id, player_id)
) WITH (fillfactor = 50);

-- O plano vale da semana indicada até o próximo plano da mesma equipe.
CREATE TABLE academy.training_plan (
  team_id bigint NOT NULL, universe_id bigint NOT NULL,
  week_start date NOT NULL CHECK (extract(isodow FROM week_start) = 1),
  focus text NOT NULL CHECK (focus IN ('balanced', 'physical', 'technical', 'tactical', 'goalkeeping')),
  intensity smallint NOT NULL CHECK (intensity BETWEEN 0 AND 100),
  PRIMARY KEY (team_id, week_start),
  FOREIGN KEY (universe_id, team_id) REFERENCES clubs.team (universe_id, id)
);

CREATE TABLE academy.match_minutes (
  match_id bigint NOT NULL,  -- sem chave estrangeira: academy não depende de matches
  player_id bigint NOT NULL, universe_id bigint NOT NULL,
  world_day date NOT NULL,
  counts_on date NOT NULL,   -- dia em que a carga entra; depois de world_day quando o aviso chega atrasado
  minutes smallint NOT NULL CHECK (minutes BETWEEN 0 AND 150),
  PRIMARY KEY (match_id, player_id), CHECK (counts_on >= world_day),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id)
);
CREATE INDEX match_minutes_day ON academy.match_minutes (universe_id, counts_on);
CREATE INDEX match_minutes_player ON academy.match_minutes (player_id, world_day);
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON academy.match_minutes FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON academy.match_minutes FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change();
