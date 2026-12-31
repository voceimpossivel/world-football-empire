-- Fechar um mundo por engano tem volta por alguns dias: nada do que era dos clubes se perde.
-- halted: o mundo está fechado e o relógio dele não faz nada, nem termina o dia aberto.
ALTER TABLE world.pace ADD COLUMN halted boolean NOT NULL DEFAULT false;
ALTER TABLE permissions.private_world ADD COLUMN reopen_until timestamptz CHECK (reopen_until IS NULL OR closed_at IS NOT NULL);
-- Quem tinha que cargo quando o anfitrião fechou.
CREATE TABLE permissions.world_closed_role (
  universe_id bigint NOT NULL REFERENCES permissions.private_world, user_id bigint NOT NULL REFERENCES identity.app_user, club_id bigint NOT NULL, role text NOT NULL,
  PRIMARY KEY (universe_id, user_id, club_id, role)
);
