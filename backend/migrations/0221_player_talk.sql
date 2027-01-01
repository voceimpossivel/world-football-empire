-- ===== conversa com o atleta e o empresário: o que eles pedem e o que foi pago na assinatura =====
-- Nasce quando os clubes acertam o valor e quem compra é uma pessoa. floor_wage_cents é o salário que o atleta aceitaria: não sai do servidor.
CREATE TABLE transfers.talk (
  negotiation_id bigint PRIMARY KEY,
  universe_id bigint NOT NULL, round int NOT NULL CHECK (round BETWEEN 1 AND 3),
  ask_wage_cents bigint NOT NULL CHECK (ask_wage_cents > 0), ask_seasons int NOT NULL CHECK (ask_seasons > 0), ask_signing_cents bigint NOT NULL CHECK (ask_signing_cents >= 0),
  floor_wage_cents bigint NOT NULL CHECK (floor_wage_cents > 0),
  -- Preenchidos quando ele assina.
  signing_cents bigint CHECK (signing_cents >= 0), agent_cents bigint CHECK (agent_cents >= 0), paid_transaction_id bigint REFERENCES finance.transaction,
  FOREIGN KEY (universe_id, negotiation_id) REFERENCES transfers.negotiation (universe_id, id)
);
