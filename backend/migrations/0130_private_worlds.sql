-- ===== mundos de pessoas: solo, ou com amigos por convite =====
-- O universo é 'custom'. Esta linha diz de quem ele é e quem pode entrar; sem ela, ou com ela fechada, só vê o universo quem tem cargo em clube dele.
CREATE TABLE permissions.private_world (
  universe_id bigint PRIMARY KEY REFERENCES world.universe,
  mode text NOT NULL CHECK (mode IN ('solo', 'shared')),
  host_user_id bigint NOT NULL REFERENCES identity.app_user,
  max_members smallint NOT NULL,
  -- Um código por vez. Trocar o código invalida o anterior; quem já entrou fica.
  invite_code text UNIQUE CHECK (invite_code ~ '^[2-9A-HJKMNP-TV-Z]{8}$'), invite_expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  CHECK (CASE mode WHEN 'solo' THEN max_members = 1 AND invite_code IS NULL ELSE max_members BETWEEN 2 AND 20 END),
  CHECK ((invite_code IS NULL) = (invite_expires_at IS NULL)), CHECK (closed_at IS NULL OR invite_code IS NULL)
);
CREATE INDEX private_world_host ON permissions.private_world (host_user_id) WHERE closed_at IS NULL;

CREATE TABLE permissions.world_member (
  universe_id bigint NOT NULL REFERENCES permissions.private_world, user_id bigint NOT NULL REFERENCES identity.app_user,
  joined_at timestamptz NOT NULL DEFAULT now(),
  -- Até que dia esta pessoa já deixou o mundo andar. Só conta em mundo que anda quando todos estão prontos, e só de quem é dono de clube.
  ready_until date,
  PRIMARY KEY (universe_id, user_id)
);
CREATE INDEX world_member_user ON permissions.world_member (user_id);

-- O serviço já confere com a linha travada; aqui o limite vale para qualquer caminho.
CREATE FUNCTION permissions.check_world_member() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE w permissions.private_world;
BEGIN
  SELECT * INTO w FROM permissions.private_world WHERE universe_id = NEW.universe_id FOR UPDATE;
  IF w.closed_at IS NOT NULL OR (SELECT count(*) FROM permissions.world_member WHERE universe_id = NEW.universe_id) >= w.max_members THEN
    RAISE EXCEPTION 'world % takes no more members', NEW.universe_id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_world_member BEFORE INSERT ON permissions.world_member FOR EACH ROW EXECUTE FUNCTION permissions.check_world_member();

-- ===== ritmo pela mão das pessoas =====
-- by_hand: a hora real não conta. O mundo anda, um dia atrás do outro, enquanto o dia corrente for menor que go_until; o dia já aberto termina de qualquer jeito.
ALTER TABLE world.pace ADD COLUMN by_hand boolean NOT NULL DEFAULT false, ADD COLUMN go_until date, ADD CHECK (go_until IS NULL OR by_hand);

-- Os pedidos de mundo são lidos a cada poucos segundos por quem espera, e a auditoria cresce sem parar.
CREATE INDEX audit_world_requests ON platform.audit (id) WHERE action = 'operations.world_requested';
CREATE INDEX audit_world_outcomes ON platform.audit (target) WHERE action IN ('operations.world_created', 'operations.world_failed');
