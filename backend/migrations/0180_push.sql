-- ===== aviso fora do jogo: Web Push, o do próprio navegador, sem conta em serviço nenhum =====
CREATE SCHEMA notifications;
-- O par de chaves com que este servidor assina os avisos (VAPID). Nasce no primeiro uso e nunca sai daqui.
CREATE TABLE notifications.sender (one boolean PRIMARY KEY DEFAULT true CHECK (one), private_jwk jsonb NOT NULL);
-- Um navegador que pediu aviso. origin: o endereço do site por onde ele pediu, que vai no contato da assinatura.
CREATE TABLE notifications.push (
  endpoint text PRIMARY KEY, user_id bigint NOT NULL REFERENCES identity.app_user, origin text NOT NULL, added_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_user ON notifications.push (user_id);
-- O que já foi avisado a cada pessoa, para a mesma coisa não tocar o celular duas vezes.
CREATE TABLE notifications.sent (user_id bigint NOT NULL REFERENCES identity.app_user, key text NOT NULL, sent_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (user_id, key));
