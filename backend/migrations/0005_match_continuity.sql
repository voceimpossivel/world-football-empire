-- Partida ao vivo: quem a simula agora e até que tick o futuro já pode ter sido visto.
CREATE TABLE matches.live (
  match_id bigint PRIMARY KEY REFERENCES matches.match,
  owner uuid,                              -- processo que simula; nulo: esperando um
  lease_until timestamptz NOT NULL DEFAULT now(),
  -- Gravado antes de publicar. Quem retoma refaz até aqui antes de aceitar ordens, para não reescrever o que já foi visto.
  horizon bigint NOT NULL DEFAULT 0 CHECK (horizon >= 0),
  recoveries int NOT NULL DEFAULT -1,      -- a primeira abertura não é uma retomada
  started_at timestamptz NOT NULL DEFAULT now()
);
-- Dado operacional: serve para retomar rápido e é apagado no fim. A partida oficial é configuração + comandos.
CREATE TABLE matches.checkpoint (
  match_id bigint NOT NULL REFERENCES matches.match, tick bigint NOT NULL CHECK (tick > 0),
  hash text NOT NULL, state bytea NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, tick)
);

CREATE TABLE matches.rollback (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  match_id bigint NOT NULL REFERENCES matches.match,
  from_tick bigint NOT NULL, to_tick bigint NOT NULL CHECK (to_tick >= 0 AND to_tick <= from_tick),
  reason text NOT NULL CHECK (reason IN ('infrastructure', 'integrity', 'agreement')),
  note text NOT NULL CHECK (length(note) BETWEEN 1 AND 500),
  actor_user_id bigint NOT NULL, at timestamptz NOT NULL DEFAULT now()
);
-- Ordens dadas no trecho desfeito continuam no registro, mas não valem.
CREATE TABLE matches.command_void (
  match_id bigint NOT NULL, side smallint NOT NULL, seq int NOT NULL,
  rollback_id bigint NOT NULL REFERENCES matches.rollback,
  PRIMARY KEY (match_id, side, seq), FOREIGN KEY (match_id, side, seq) REFERENCES matches.command (match_id, side, seq)
);
-- Quando cada lado passou ao controle automático ou voltou. Trilha para investigar desconexões.
CREATE TABLE matches.control_change (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  match_id bigint NOT NULL REFERENCES matches.match, side smallint NOT NULL CHECK (side IN (0, 1)),
  tick bigint NOT NULL CHECK (tick >= 0), control text NOT NULL CHECK (control IN ('human', 'autopilot')),
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX control_change_match ON matches.control_change (match_id);
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['rollback', 'command_void', 'control_change'] LOOP
    EXECUTE format('CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON matches.%I FOR EACH ROW EXECUTE FUNCTION platform.forbid_change()', t);
    EXECUTE format('CREATE TRIGGER no_truncate BEFORE TRUNCATE ON matches.%I FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change()', t);
    EXECUTE format('CREATE TRIGGER live_only BEFORE INSERT ON matches.%I FOR EACH ROW EXECUTE FUNCTION matches.require_live()', t);
  END LOOP;
END $$;
