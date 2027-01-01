-- ===== o salário que o atleta ganhava quando a conversa começou: quem compra olha antes de oferecer =====
ALTER TABLE transfers.talk ADD COLUMN current_wage_cents bigint CHECK (current_wage_cents >= 0);
