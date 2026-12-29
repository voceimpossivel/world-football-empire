-- Vínculo com o provedor de autenticação. Nenhuma senha ou e-mail é guardado aqui.
CREATE TABLE identity.external_identity (
  issuer text NOT NULL, subject text NOT NULL,
  user_id bigint NOT NULL REFERENCES identity.app_user,
  linked_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (issuer, subject)
);
CREATE INDEX external_identity_user ON identity.external_identity (user_id);
CREATE TABLE identity.session (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id bigint NOT NULL REFERENCES identity.app_user,
  token_hash bytea NOT NULL UNIQUE,        -- SHA-256; vazar o banco não vaza sessões utilizáveis
  login_token_hash bytea NOT NULL UNIQUE,  -- cada token do provedor abre uma única sessão
  device text NOT NULL CHECK (length(device) BETWEEN 1 AND 80),
  created_at timestamptz NOT NULL DEFAULT now(), last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL, revoked_at timestamptz
);
CREATE INDEX session_by_user ON identity.session (user_id);

CREATE SCHEMA multiplayer;
-- Presença é descartável: perder a tabela numa queda só faz todos parecerem offline por um minuto.
CREATE UNLOGGED TABLE multiplayer.presence (
  user_id bigint PRIMARY KEY, status text NOT NULL CHECK (status IN ('online', 'busy', 'in_match')),
  seen_at timestamptz NOT NULL DEFAULT now()
);
