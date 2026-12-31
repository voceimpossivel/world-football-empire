-- Sempre há um limite: o prazo de quem não responde passa a ser em minutos, sem "esperar sempre".
ALTER TABLE permissions.private_world ADD COLUMN wait_minutes int NOT NULL DEFAULT 30 CHECK (wait_minutes BETWEEN 5 AND 10080);
UPDATE permissions.private_world SET wait_minutes = wait_hours * 60 WHERE wait_hours IS NOT NULL AND wait_hours <> 24; -- 24 h era o padrão de fábrica, que agora é 30 minutos
-- Quem esperava sempre pode já ter alguém pronto: o servidor reconta e marca a hora certa.
UPDATE permissions.private_world SET moves_at = clock_timestamp() WHERE wait_hours IS NULL AND closed_at IS NULL;
ALTER TABLE permissions.private_world DROP COLUMN wait_hours;
