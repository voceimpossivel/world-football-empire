-- Em que versão das regras do mundo cada universo está. Os passos ficam no código (modules/world).
CREATE TABLE world.universe_version (
  universe_id bigint PRIMARY KEY REFERENCES world.universe,
  version int NOT NULL CHECK (version > 0)
);
-- A versão só sobe de um em um; a chave impede registrar o mesmo passo duas vezes.
CREATE TABLE world.universe_version_change (
  universe_id bigint NOT NULL REFERENCES world.universe,
  to_version int NOT NULL CHECK (to_version > 1),
  step text NOT NULL,
  mode text NOT NULL CHECK (mode IN ('automatic', 'assisted')),
  approved_by bigint, note text CHECK (length(note) BETWEEN 1 AND 500),  -- só o número do usuário, como na auditoria
  at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (universe_id, to_version),
  CHECK ((mode = 'assisted') = (approved_by IS NOT NULL AND note IS NOT NULL))
);
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON world.universe_version_change FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON world.universe_version_change FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change();

INSERT INTO world.universe_version SELECT id, 1 FROM world.universe;
-- Universo criado sem informar a versão conta como da primeira: na dúvida, nada é dado como já aplicado.
CREATE FUNCTION world.default_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO world.universe_version VALUES (NEW.id, 1) ON CONFLICT DO NOTHING;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER default_version AFTER INSERT ON world.universe DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION world.default_version();
