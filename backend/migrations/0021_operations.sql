-- Qual servidor simula, ou simulou por último, cada partida.
ALTER TABLE matches.live ADD COLUMN server text CHECK (length(server) BETWEEN 1 AND 100);
-- Uma linha por falha: responde "qual partida falhou, quando e em que servidor", mesmo depois de resolvida.
CREATE TABLE matches.failure (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  match_id bigint NOT NULL REFERENCES matches.match,
  server text NOT NULL CHECK (length(server) BETWEEN 1 AND 100),
  phase text NOT NULL CHECK (phase IN ('open', 'play')),  -- ao assumir a partida ou durante a simulação
  tick bigint CHECK (tick >= 0),                          -- nulo: nem chegou a abrir
  message text NOT NULL CHECK (length(message) <= 500),
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX failure_match ON matches.failure (match_id, at);
CREATE INDEX failure_at ON matches.failure (at);
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON matches.failure FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON matches.failure FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change();

-- Toda mudança de cargo, ou do que um cargo permite, deixa rastro, venha do jogo ou de um comando manual no banco.
-- Quem fez: SET LOCAL wfe.actor_user_id e, opcionalmente, wfe.reason. Sem isso, fica registrado só o usuário do banco.
CREATE FUNCTION permissions.audit_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r jsonb := to_jsonb(CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END);
BEGIN
  INSERT INTO platform.audit (actor_user_id, action, target, detail) VALUES (
    nullif(current_setting('wfe.actor_user_id', true), '')::bigint,
    'permissions.' || TG_TABLE_NAME || '_' || CASE TG_OP WHEN 'INSERT' THEN 'added' WHEN 'DELETE' THEN 'removed' ELSE 'changed' END,
    coalesce('club:' || (r->>'club_id'), 'role:' || (r->>'role')),
    jsonb_strip_nulls(jsonb_build_object(
      'before', CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END, 'after', CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END,
      'reason', nullif(current_setting('wfe.reason', true), ''), 'dbUser', session_user)));
  RETURN NULL;
END $$;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['club_role', 'role_permission'] LOOP
    EXECUTE format('CREATE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON permissions.%I FOR EACH ROW EXECUTE FUNCTION permissions.audit_change()', t);
    EXECUTE format('CREATE TRIGGER no_truncate BEFORE TRUNCATE ON permissions.%I FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change()', t);
  END LOOP;
END $$;

-- A entrega de eventos procura por tipo a cada segundo.
CREATE INDEX event_type ON platform.event (type, position);

-- Consultas de operação por período.
CREATE INDEX control_change_at ON matches.control_change (at);
CREATE INDEX match_completed_at ON matches.match (completed_at) WHERE completed_at IS NOT NULL;
