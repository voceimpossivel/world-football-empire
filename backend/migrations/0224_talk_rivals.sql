-- Quantos outros clubes procuraram o atleta quando a conversa começou: é o que encarece o pedido.
ALTER TABLE transfers.talk ADD COLUMN rivals int NOT NULL DEFAULT 0 CHECK (rivals >= 0);
