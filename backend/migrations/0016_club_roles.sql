-- ===== cargos: uma pessoa trabalha em um só clube de cada universo, qualquer que seja o cargo =====
-- Antes só o proprietário era limitado; um técnico de dois clubes jogaria contra si mesmo.
ALTER TABLE permissions.club_role ADD CONSTRAINT one_club_per_universe EXCLUDE USING gist (user_id WITH =, universe_id WITH =, club_id WITH <>);

-- Clube de gente sem proprietário não poderia mais ser gerido nem assumido. No fim da transação: transferir troca um pelo outro, largar devolve à IA.
CREATE FUNCTION permissions.keep_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM clubs.club WHERE id = OLD.club_id AND control = 'human')
     AND NOT EXISTS (SELECT 1 FROM permissions.club_role WHERE club_id = OLD.club_id AND role = 'owner') THEN
    RAISE EXCEPTION 'club % would be left without an owner', OLD.club_id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER keep_owner AFTER UPDATE OR DELETE ON permissions.club_role DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (OLD.role = 'owner') EXECUTE FUNCTION permissions.keep_owner();

-- Quem gere cargos só mexe em cargo que não pode mais do que ele. x_youth está contida em x. Proprietário, só o próprio proprietário passa adiante.
CREATE FUNCTION permissions.can_grant(who bigint, club bigint, target text) RETURNS boolean LANGUAGE sql STABLE AS $$
  WITH mine AS (SELECT r.role, p.permission FROM permissions.club_role r JOIN permissions.role_permission p USING (role) WHERE r.user_id = who AND r.club_id = club)
  SELECT EXISTS (SELECT 1 FROM mine WHERE permission = 'roles.manage')
    AND (target <> 'owner' OR EXISTS (SELECT 1 FROM mine WHERE role = 'owner'))
    AND NOT EXISTS (SELECT 1 FROM permissions.role_permission p WHERE p.role = target
      AND NOT EXISTS (SELECT 1 FROM mine WHERE permission IN (p.permission, regexp_replace(p.permission, '_youth$', ''))))
$$;

-- ===== convites: ninguém recebe cargo sem aceitar. Convite de 'owner' é a transferência do clube =====
CREATE TABLE permissions.role_invite (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL, club_id bigint NOT NULL,
  user_id bigint NOT NULL REFERENCES identity.app_user, invited_by bigint NOT NULL REFERENCES identity.app_user,
  role text NOT NULL CHECK (role IN ('owner', 'coach', 'sporting_director', 'finance_director', 'youth_coordinator')),
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'accepted', 'declined', 'cancelled', 'expired')),
  created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL DEFAULT now() + interval '7 days', decided_at timestamptz,
  CHECK (user_id <> invited_by), CHECK (expires_at > created_at), CHECK ((state = 'pending') = (decided_at IS NULL)),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id)
);
CREATE UNIQUE INDEX one_pending_invite ON permissions.role_invite (club_id, user_id, role) WHERE state = 'pending';
CREATE UNIQUE INDEX one_pending_transfer ON permissions.role_invite (club_id) WHERE state = 'pending' AND role = 'owner';
CREATE INDEX role_invite_user ON permissions.role_invite (user_id);
CREATE INDEX role_invite_inviter ON permissions.role_invite (invited_by) WHERE state = 'pending';

CREATE FUNCTION permissions.check_invite() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.state <> 'pending' OR TG_OP = 'UPDATE' AND (OLD.state <> 'pending' OR NEW.state = 'pending'
     OR (NEW.id, NEW.club_id, NEW.user_id, NEW.invited_by, NEW.role, NEW.created_at, NEW.expires_at) IS DISTINCT FROM (OLD.id, OLD.club_id, OLD.user_id, OLD.invited_by, OLD.role, OLD.created_at, OLD.expires_at)) THEN
    RAISE EXCEPTION 'an invite starts pending and is decided once' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  -- Vale quando convida e de novo quando aceita: o convite não sobrevive ao poder de quem o fez.
  IF NEW.state IN ('pending', 'accepted') AND NOT permissions.can_grant(NEW.invited_by, NEW.club_id, NEW.role) THEN
    RAISE EXCEPTION 'user % cannot grant % in club %', NEW.invited_by, NEW.role, NEW.club_id USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.state = 'accepted' AND NEW.expires_at <= now() THEN RAISE EXCEPTION 'invite % expired', NEW.id USING ERRCODE = 'check_violation'; END IF;
  IF NEW.state <> 'pending' THEN NEW.decided_at := now(); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER fill_universe BEFORE INSERT ON permissions.role_invite FOR EACH ROW EXECUTE FUNCTION permissions.fill_universe();
CREATE TRIGGER check_invite BEFORE INSERT OR UPDATE ON permissions.role_invite FOR EACH ROW EXECUTE FUNCTION permissions.check_invite();
-- Mesmo formato de permissions.audit_change, que em banco novo só nasce na migração 0021, depois desta.
CREATE FUNCTION permissions.audit_invite() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO platform.audit (actor_user_id, action, target, detail) VALUES (
    nullif(current_setting('wfe.actor_user_id', true), '')::bigint,
    'permissions.role_invite_' || CASE TG_OP WHEN 'INSERT' THEN 'added' WHEN 'DELETE' THEN 'removed' ELSE 'changed' END,
    'club:' || CASE TG_OP WHEN 'DELETE' THEN OLD.club_id ELSE NEW.club_id END,
    jsonb_strip_nulls(jsonb_build_object(
      'before', CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END, 'after', CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END,
      'reason', nullif(current_setting('wfe.reason', true), ''), 'dbUser', session_user)));
  RETURN NULL;
END $$;
CREATE TRIGGER audit_change AFTER INSERT OR UPDATE ON permissions.role_invite FOR EACH ROW EXECUTE FUNCTION permissions.audit_invite();
-- A limpeza periódica dos já encerrados não é decisão de ninguém e fica fora do rastro.
CREATE TRIGGER audit_delete AFTER DELETE ON permissions.role_invite FOR EACH ROW WHEN (OLD.state = 'pending') EXECUTE FUNCTION permissions.audit_invite();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON permissions.role_invite FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change();

-- Busca de pessoa pelo começo do apelido.
CREATE INDEX app_user_handle_prefix ON identity.app_user (lower(handle) text_pattern_ops) WHERE deleted_at IS NULL;
