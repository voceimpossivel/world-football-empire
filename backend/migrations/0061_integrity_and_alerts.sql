-- Uma linha por conferência automática de integridade, terminada ou não. É o que diz se o banco foi conferido, quando, e o que se achou.
CREATE TABLE platform.integrity_run (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  server text NOT NULL CHECK (length(server) BETWEEN 1 AND 100),
  started_at timestamptz NOT NULL,
  finished_at timestamptz NOT NULL DEFAULT now(),
  checks jsonb CHECK (jsonb_typeof(checks) = 'array'),
  error text CHECK (length(error) <= 500),                 -- não pôde conferir: não é o mesmo que ter achado problema
  CHECK ((checks IS NULL) <> (error IS NULL)), CHECK (finished_at >= started_at)
);
CREATE INDEX integrity_run_finished ON platform.integrity_run (finished_at DESC);
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON platform.integrity_run FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON platform.integrity_run FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change();

-- Alertas, um só por assunto em aberto, sejam quantos forem os servidores. As duas colunas *_sent_at dizem o que já saiu para o endereço configurado.
CREATE TABLE platform.alert (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  rule text NOT NULL, subject text NOT NULL,
  severity text NOT NULL CHECK (severity IN ('critical', 'warning')),
  value double precision NOT NULL, threshold double precision NOT NULL,
  detail text NOT NULL CHECK (length(detail) <= 1000),
  server text NOT NULL,                                    -- quem percebeu
  fired_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz,
  fired_sent_at timestamptz, resolved_sent_at timestamptz,
  CHECK (resolved_at >= fired_at), CHECK (resolved_sent_at IS NULL OR resolved_at IS NOT NULL)
);
CREATE UNIQUE INDEX alert_open ON platform.alert (rule, subject) WHERE resolved_at IS NULL;
CREATE INDEX alert_unsent ON platform.alert (id) WHERE fired_sent_at IS NULL OR (resolved_at IS NOT NULL AND resolved_sent_at IS NULL);
CREATE TRIGGER no_delete BEFORE DELETE ON platform.alert FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON platform.alert FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change();
