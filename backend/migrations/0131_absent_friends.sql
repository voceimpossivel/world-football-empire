-- Mundo que anda à mão não pode ficar parado para sempre por causa de quem sumiu.
-- wait_hours: quanto se espera por um dono de clube que não respondeu, contado do primeiro que ficou pronto; nulo, sempre.
-- moves_at: quando o mundo segue sem quem falta, para o servidor saber sem recontar; nulo, ninguém está esperando.
ALTER TABLE permissions.private_world ADD COLUMN wait_hours smallint DEFAULT 24 CHECK (wait_hours BETWEEN 1 AND 168), ADD COLUMN moves_at timestamptz;
CREATE INDEX private_world_moves ON permissions.private_world (moves_at) WHERE moves_at IS NOT NULL;
-- Última resposta da pessoa: ficou pronta, pediu para esperar ou assumiu um clube. Quem responde ganha o prazo inteiro.
ALTER TABLE permissions.world_member ADD COLUMN answered_at timestamptz;
