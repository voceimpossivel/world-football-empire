-- Até onde cada consumidor já recebeu tudo. Sem isto, cada busca por pendentes relia o histórico inteiro e o mundo ficava mais lento a cada temporada.
-- É só um atalho: quem decide se um evento foi entregue continua sendo event_consumption, e apagar esta tabela não perde nem repete nada.
CREATE TABLE platform.event_cursor (
  consumer text PRIMARY KEY CHECK (length(consumer) BETWEEN 1 AND 100),
  types text[] NOT NULL CHECK (cardinality(types) > 0),   -- vale só para estes tipos: quem passa a pedir outro volta a ler do começo
  position bigint NOT NULL CHECK (position >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Apagar entregas é o jeito de pedir reentrega: o atalho daquele consumidor recomeça junto, senão os eventos antigos seriam pulados em silêncio.
CREATE FUNCTION platform.restart_event_cursor() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'TRUNCATE' THEN DELETE FROM platform.event_cursor;
  ELSE DELETE FROM platform.event_cursor WHERE consumer IN (SELECT consumer FROM gone);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER restart_cursor AFTER DELETE ON platform.event_consumption REFERENCING OLD TABLE AS gone FOR EACH STATEMENT EXECUTE FUNCTION platform.restart_event_cursor();
CREATE TRIGGER restart_cursor_all AFTER TRUNCATE ON platform.event_consumption FOR EACH STATEMENT EXECUTE FUNCTION platform.restart_event_cursor();
