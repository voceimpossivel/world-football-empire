-- O atleta satisfeito também procura o clube: aceita pouco a mais para ficar mais tempo.
ALTER TABLE squad.raise_request DROP CONSTRAINT raise_request_reason_check,
  ADD CONSTRAINT raise_request_reason_check CHECK (reason IN ('valued', 'offer', 'loyal'));
