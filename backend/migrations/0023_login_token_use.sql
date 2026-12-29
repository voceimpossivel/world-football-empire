-- Uso único do token de login. Fica fora da sessão porque apagar a conta apaga as sessões, e o token ainda vale por minutos.
-- Só o resumo criptográfico, sem ligação com a pessoa; apagado depois de uma semana.
CREATE TABLE identity.used_login_token (hash bytea PRIMARY KEY, used_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX used_login_token_age ON identity.used_login_token (used_at);
INSERT INTO identity.used_login_token (hash, used_at) SELECT login_token_hash, created_at FROM identity.session;
