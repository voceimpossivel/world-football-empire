-- Quem deixou o prazo vencer não é esperado de novo a cada avanço: fica ausente até responder.
ALTER TABLE permissions.world_member ADD COLUMN absent boolean NOT NULL DEFAULT false;
