-- Modelo essencial da primeira fatia vertical.
-- Dinheiro: bigint em centavos. Datas do mundo: date. Horário real: timestamptz.
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ===== plataforma (compartilhada, sem regra de negócio) =====
CREATE SCHEMA platform;
CREATE FUNCTION platform.forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_SCHEMA || '.' || TG_TABLE_NAME USING ERRCODE = 'integrity_constraint_violation';
END $$;

CREATE TABLE platform.event (
  position     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id           uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  type         text NOT NULL CHECK (type ~ '^[a-z]+\.[a-z_]+$'),
  version      int NOT NULL CHECK (version > 0),
  source       text NOT NULL,
  universe_id  bigint,
  occurred_at  timestamptz NOT NULL DEFAULT now(),
  data         jsonb NOT NULL,
  dedupe_key   text UNIQUE
);
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON platform.event FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();
-- Um consumidor registra o evento na mesma transação do efeito: efeito exatamente uma vez.
CREATE TABLE platform.event_consumption (
  consumer text NOT NULL,
  event_id uuid NOT NULL REFERENCES platform.event (id),
  consumed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (consumer, event_id)
);
CREATE TABLE platform.audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_user_id bigint, action text NOT NULL, target text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}', at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON platform.audit FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();

-- ===== world =====
CREATE SCHEMA world;
CREATE TABLE world.universe (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('official', 'custom', 'competitive')),
  current_day date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE world.confederation (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL REFERENCES world.universe, name text NOT NULL, UNIQUE (universe_id, name)
);
CREATE TABLE world.country (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL REFERENCES world.universe,
  confederation_id bigint REFERENCES world.confederation,
  code text NOT NULL, name text NOT NULL,
  UNIQUE (universe_id, code), UNIQUE (universe_id, id)
);

-- ===== identity =====
CREATE SCHEMA identity;
-- Credenciais ficam fora daqui: a etapa 02 decide o provedor de autenticação.
CREATE TABLE identity.app_user (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  handle text NOT NULL, locale text NOT NULL DEFAULT 'pt-BR',
  created_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz
);
CREATE UNIQUE INDEX app_user_handle ON identity.app_user (lower(handle));

-- ===== clubs =====
CREATE SCHEMA clubs;
CREATE TABLE clubs.club (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL REFERENCES world.universe,
  country_id bigint NOT NULL,
  name text NOT NULL, short_name text NOT NULL CHECK (length(short_name) BETWEEN 2 AND 4),
  control text NOT NULL CHECK (control IN ('human', 'ai')),
  content_origin text NOT NULL CHECK (content_origin IN ('licensed', 'public', 'procedural', 'custom', 'community')),
  UNIQUE (universe_id, name), UNIQUE (universe_id, id),
  FOREIGN KEY (universe_id, country_id) REFERENCES world.country (universe_id, id)
);
CREATE TABLE clubs.team_category (
  code text PRIMARY KEY, gender text NOT NULL CHECK (gender IN ('men', 'women')),
  max_age int CHECK (max_age BETWEEN 10 AND 40)
);
INSERT INTO clubs.team_category VALUES
  ('men_first','men',NULL),('women_first','women',NULL),('men_reserve','men',NULL),
  ('men_u23','men',23),('men_u20','men',20),('men_u19','men',19),('men_u18','men',18),('men_u17','men',17),
  ('men_u16','men',16),('men_u15','men',15),('men_u14','men',14),('men_u13','men',13);
CREATE TABLE clubs.team (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL, club_id bigint NOT NULL,
  category text NOT NULL REFERENCES clubs.team_category,
  UNIQUE (club_id, category), UNIQUE (universe_id, id),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id)
);

-- ===== permissions =====
CREATE SCHEMA permissions;
CREATE TABLE permissions.role_permission (role text NOT NULL, permission text NOT NULL, PRIMARY KEY (role, permission));
INSERT INTO permissions.role_permission VALUES
  ('owner','match.command'),('owner','finance.post'),('owner','roles.manage'),
  ('coach','match.command'),('finance_director','finance.post');
CREATE TABLE permissions.club_role (
  user_id bigint NOT NULL REFERENCES identity.app_user, club_id bigint NOT NULL REFERENCES clubs.club,
  role text NOT NULL CHECK (role IN ('owner', 'coach', 'sporting_director', 'finance_director', 'youth_coordinator')),
  granted_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (user_id, club_id, role)
);

-- ===== players =====
CREATE SCHEMA players;
CREATE TABLE players.player (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL REFERENCES world.universe,
  country_id bigint NOT NULL,
  full_name text NOT NULL, birth_date date NOT NULL,
  gender text NOT NULL CHECK (gender IN ('men', 'women')),
  preferred_foot text NOT NULL CHECK (preferred_foot IN ('left', 'right', 'both')),
  height_cm int NOT NULL CHECK (height_cm BETWEEN 120 AND 220),
  retired_on date, content_origin text NOT NULL DEFAULT 'procedural',
  UNIQUE (universe_id, id),
  FOREIGN KEY (universe_id, country_id) REFERENCES world.country (universe_id, id)
);
-- Uma linha por mudança: a evolução do atleta é consultável para sempre.
CREATE TABLE players.attribute_history (
  player_id bigint NOT NULL REFERENCES players.player, effective_on date NOT NULL,
  pace smallint NOT NULL, acceleration smallint NOT NULL, stamina smallint NOT NULL, strength smallint NOT NULL,
  passing smallint NOT NULL, dribbling smallint NOT NULL, finishing smallint NOT NULL, tackling smallint NOT NULL,
  positioning smallint NOT NULL, goalkeeping smallint NOT NULL, composure smallint NOT NULL,
  PRIMARY KEY (player_id, effective_on),
  CHECK (LEAST(pace, acceleration, stamina, strength, passing, dribbling, finishing, tackling, positioning, goalkeeping, composure) >= 1
     AND GREATEST(pace, acceleration, stamina, strength, passing, dribbling, finishing, tackling, positioning, goalkeeping, composure) <= 100)
);

-- ===== contracts =====
CREATE SCHEMA contracts;
CREATE TABLE contracts.contract (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL, club_id bigint NOT NULL, player_id bigint NOT NULL,
  period daterange NOT NULL CHECK (NOT isempty(period) AND NOT lower_inf(period) AND NOT upper_inf(period)),
  wage_cents_month bigint NOT NULL CHECK (wage_cents_month >= 0),
  -- Dois clubes nunca têm o mesmo atleta sob contrato no mesmo dia.
  EXCLUDE USING gist (player_id WITH =, period WITH &&),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id)
);
CREATE INDEX contract_club ON contracts.contract (club_id);

-- ===== finance: partidas dobradas =====
CREATE SCHEMA finance;
CREATE TABLE finance.account (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  club_id bigint NOT NULL REFERENCES clubs.club, code text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('asset', 'liability', 'equity', 'revenue', 'expense')),
  UNIQUE (club_id, code), UNIQUE (club_id, id)
);
CREATE TABLE finance.transaction (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  club_id bigint NOT NULL REFERENCES clubs.club, world_day date NOT NULL,
  description text NOT NULL, idempotency_key text NOT NULL,
  posted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (club_id, idempotency_key), UNIQUE (club_id, id)
);
CREATE TABLE finance.entry (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  club_id bigint NOT NULL, transaction_id bigint NOT NULL, account_id bigint NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents <> 0),  -- positivo: débito; negativo: crédito
  FOREIGN KEY (club_id, transaction_id) REFERENCES finance.transaction (club_id, id),
  FOREIGN KEY (club_id, account_id) REFERENCES finance.account (club_id, id)
);
CREATE INDEX entry_account ON finance.entry (account_id);
CREATE INDEX entry_transaction ON finance.entry (transaction_id);
CREATE FUNCTION finance.assert_balanced() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE t bigint := CASE TG_TABLE_NAME WHEN 'entry' THEN (to_jsonb(NEW)->>'transaction_id')::bigint ELSE (to_jsonb(NEW)->>'id')::bigint END;
        total numeric; n int;
BEGIN
  SELECT coalesce(sum(amount_cents), 0), count(*) INTO total, n FROM finance.entry WHERE transaction_id = t;
  IF total <> 0 OR n < 2 THEN
    RAISE EXCEPTION 'transaction % is not balanced (sum %, entries %)', t, total, n USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER balanced AFTER INSERT ON finance.entry DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION finance.assert_balanced();
CREATE CONSTRAINT TRIGGER balanced AFTER INSERT ON finance.transaction DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION finance.assert_balanced();
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON finance.entry FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON finance.transaction FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();

-- ===== competitions e calendar =====
CREATE SCHEMA competitions;
CREATE TABLE competitions.rule_set (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name text NOT NULL, version int NOT NULL CHECK (version > 0),
  half_seconds int NOT NULL CHECK (half_seconds BETWEEN 60 AND 3600),
  max_substitutions int NOT NULL CHECK (max_substitutions BETWEEN 0 AND 23),
  pitch_length_m double precision NOT NULL CHECK (pitch_length_m BETWEEN 40 AND 120),
  pitch_width_m double precision NOT NULL CHECK (pitch_width_m BETWEEN 25 AND 90),
  UNIQUE (name, version)
);
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON competitions.rule_set FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();
CREATE TABLE competitions.competition (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, universe_id bigint NOT NULL REFERENCES world.universe,
  country_id bigint, name text NOT NULL, category text NOT NULL REFERENCES clubs.team_category,
  UNIQUE (universe_id, name), FOREIGN KEY (universe_id, country_id) REFERENCES world.country (universe_id, id)
);
CREATE TABLE competitions.edition (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, competition_id bigint NOT NULL REFERENCES competitions.competition,
  season text NOT NULL, rule_set_id bigint NOT NULL REFERENCES competitions.rule_set, UNIQUE (competition_id, season)
);
CREATE SCHEMA calendar;
CREATE TABLE calendar.fixture (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, universe_id bigint NOT NULL REFERENCES world.universe,
  edition_id bigint REFERENCES competitions.edition,  -- nulo: amistoso
  home_team_id bigint NOT NULL, away_team_id bigint NOT NULL, world_day date NOT NULL,
  CHECK (home_team_id <> away_team_id),
  FOREIGN KEY (universe_id, home_team_id) REFERENCES clubs.team (universe_id, id),
  FOREIGN KEY (universe_id, away_team_id) REFERENCES clubs.team (universe_id, id)
);
CREATE INDEX fixture_day ON calendar.fixture (universe_id, world_day);

-- ===== matches =====
CREATE SCHEMA matches;
CREATE TABLE matches.match (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  fixture_id bigint NOT NULL UNIQUE REFERENCES calendar.fixture,
  status text NOT NULL DEFAULT 'live' CHECK (status IN ('live', 'completed', 'void')),
  -- Tudo que a simulação recebe fica congelado aqui para auditoria e replay.
  engine_rules_version int NOT NULL, seed bigint NOT NULL CHECK (seed >= 0),
  half_seconds int NOT NULL, max_substitutions int NOT NULL,
  pitch_length_m double precision NOT NULL, pitch_width_m double precision NOT NULL,
  surface text NOT NULL CHECK (surface IN ('dry_grass', 'wet_grass', 'synthetic')),
  final_hash text, final_tick bigint, completed_at timestamptz,
  CHECK ((status = 'completed') = (final_hash IS NOT NULL AND final_tick IS NOT NULL AND completed_at IS NOT NULL))
);
CREATE TABLE matches.lineup (
  match_id bigint NOT NULL REFERENCES matches.match, side smallint NOT NULL CHECK (side IN (0, 1)),
  roster_index smallint NOT NULL CHECK (roster_index >= 0),
  player_id bigint NOT NULL REFERENCES players.player,
  max_speed double precision NOT NULL CHECK (max_speed > 0), accel double precision NOT NULL CHECK (accel > 0),
  stamina double precision NOT NULL CHECK (stamina BETWEEN 0 AND 1),
  PRIMARY KEY (match_id, side, roster_index), UNIQUE (match_id, player_id)
);
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON matches.lineup FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();
CREATE TABLE matches.command (
  match_id bigint NOT NULL REFERENCES matches.match, side smallint NOT NULL CHECK (side IN (0, 1)),
  seq int NOT NULL CHECK (seq > 0), user_id bigint NOT NULL REFERENCES identity.app_user,
  client_key uuid NOT NULL, received_tick bigint NOT NULL CHECK (received_tick >= 0),
  type smallint NOT NULL CHECK (type BETWEEN 0 AND 4), a int NOT NULL, b int NOT NULL DEFAULT 0,
  received_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, side, seq), UNIQUE (match_id, user_id, client_key)
);
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON matches.command FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();
CREATE TABLE matches.match_event (
  match_id bigint NOT NULL REFERENCES matches.match, ordinal int NOT NULL, tick bigint NOT NULL,
  type text NOT NULL, side smallint, command_seq int, detail text NOT NULL DEFAULT '', PRIMARY KEY (match_id, ordinal)
);
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON matches.match_event FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();

-- ===== academy =====
CREATE SCHEMA academy;
CREATE TABLE academy.squad_member (
  team_id bigint NOT NULL REFERENCES clubs.team, player_id bigint NOT NULL REFERENCES players.player,
  period daterange NOT NULL CHECK (NOT isempty(period)), EXCLUDE USING gist (player_id WITH =, team_id WITH =, period WITH &&)
);
-- Potencial é sempre uma faixa com confiança, por observador e data. Não existe "potencial real" armazenado.
CREATE TABLE academy.potential_estimate (
  player_id bigint NOT NULL REFERENCES players.player, club_id bigint NOT NULL REFERENCES clubs.club, estimated_on date NOT NULL,
  low smallint NOT NULL, high smallint NOT NULL, confidence real NOT NULL CHECK (confidence > 0 AND confidence < 1),
  CHECK (low >= 1 AND high <= 100 AND low < high), PRIMARY KEY (player_id, club_id, estimated_on)
);
CREATE TABLE academy.training_session (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, team_id bigint NOT NULL REFERENCES clubs.team,
  world_day date NOT NULL, focus text NOT NULL, intensity smallint NOT NULL CHECK (intensity BETWEEN 0 AND 100)
);
