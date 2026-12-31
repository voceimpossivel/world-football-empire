-- Dia por relógio só existe em mundo com amigos: quem joga sem mais ninguém avança pelo próprio botão.
UPDATE world.pace p SET by_hand = true, paused = false, go_until = NULL
  WHERE NOT p.by_hand AND EXISTS (SELECT 1 FROM permissions.private_world w WHERE w.universe_id = p.universe_id)
    AND (SELECT count(*) FROM permissions.world_member m WHERE m.universe_id = p.universe_id) < 2;
