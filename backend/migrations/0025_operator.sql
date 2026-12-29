-- Quem opera o jogo: vê falhas, alertas e a investigação de qualquer partida. Não dá poder sobre clubes nem resultados.
-- Só se concede por comando no servidor (src/app/operator.ts), nunca pela API.
CREATE TABLE permissions.operator (
  user_id bigint PRIMARY KEY REFERENCES identity.app_user,
  note text NOT NULL CHECK (length(note) BETWEEN 1 AND 200),
  granted_at timestamptz NOT NULL DEFAULT now()
);
-- A mesma auditoria dos cargos, agora também com alvo "user:".
CREATE OR REPLACE FUNCTION permissions.audit_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r jsonb := to_jsonb(CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END);
BEGIN
  INSERT INTO platform.audit (actor_user_id, action, target, detail) VALUES (
    nullif(current_setting('wfe.actor_user_id', true), '')::bigint,
    'permissions.' || TG_TABLE_NAME || '_' || CASE TG_OP WHEN 'INSERT' THEN 'added' WHEN 'DELETE' THEN 'removed' ELSE 'changed' END,
    coalesce('club:' || (r->>'club_id'), 'role:' || (r->>'role'), 'user:' || (r->>'user_id')),
    jsonb_strip_nulls(jsonb_build_object(
      'before', CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END, 'after', CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END,
      'reason', nullif(current_setting('wfe.reason', true), ''), 'dbUser', session_user)));
  RETURN NULL;
END $$;
CREATE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON permissions.operator FOR EACH ROW EXECUTE FUNCTION permissions.audit_change();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON permissions.operator FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change();
