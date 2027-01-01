-- Quando alguém pede "esperem por mim" (fica pronto depois, sem data), o prazo do dia recomeça a partir daí.
-- Entrar no mundo ou pegar um clube não conta como pedido de espera.
ALTER TABLE permissions.world_member ADD COLUMN wait_asked_at timestamptz;
