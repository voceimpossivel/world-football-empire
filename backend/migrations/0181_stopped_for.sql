-- Quem tem o assunto que parou o avanço à mão: os outros do mundo ficam sabendo por que ele parou.
ALTER TABLE permissions.private_world ADD COLUMN stopped_for bigint[] NOT NULL DEFAULT '{}';
