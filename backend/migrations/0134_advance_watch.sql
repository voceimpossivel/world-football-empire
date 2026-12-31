-- Avanço à mão: o dia de onde o mundo saiu e o que já pedia decisão naquele momento. O que aparecer depois o para e entra no resumo.
ALTER TABLE permissions.private_world ADD COLUMN went_from date, ADD COLUMN seen text[] NOT NULL DEFAULT '{}';
