-- Condição 8 (regras 17 do motor): numa troca (tipo 4), só vale se quem sai (a) já tiver amarelo quando chegar a hora.
ALTER TABLE matches.command DROP CONSTRAINT command_only_when_check, ADD CONSTRAINT command_only_when_check CHECK (only_when BETWEEN 0 AND 8);
