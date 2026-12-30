-- Atleta que joga num clube que não existe no jogo: foi criado para completar uma seleção com jogo oficial.
-- Pode ser convocado, mas não está livre no mercado nem passa pela virada de quem ficou sem clube.
ALTER TABLE players.player ADD COLUMN outside boolean NOT NULL DEFAULT false;
UPDATE players.player p SET outside = true
  WHERE EXISTS (SELECT 1 FROM academy.call_up c WHERE c.player_id = p.id) AND NOT EXISTS (SELECT 1 FROM contracts.contract c WHERE c.player_id = p.id);
