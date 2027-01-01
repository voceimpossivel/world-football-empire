-- O pedido anterior do empresário, para dizer o que mudou (desceu o salário, o contrato encurtou).
ALTER TABLE transfers.talk
  ADD COLUMN prev_ask_wage_cents bigint,
  ADD COLUMN prev_ask_until date;
