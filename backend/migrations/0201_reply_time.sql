-- ===== resposta em minutos: a hora de relógio em que o clube do computador responde =====
-- Uma linha por conversa à espera. Vale só para o passo (version) em que foi marcada; passo novo ou conversa encerrada a deixam sem efeito.
CREATE TABLE transfers.pending_reply (
  negotiation_id bigint PRIMARY KEY REFERENCES transfers.negotiation ON DELETE CASCADE,
  universe_id bigint NOT NULL, version int NOT NULL, reply_at timestamptz NOT NULL,
  FOREIGN KEY (universe_id, negotiation_id) REFERENCES transfers.negotiation (universe_id, id) ON DELETE CASCADE
);
CREATE INDEX pending_reply_at ON transfers.pending_reply (reply_at);
