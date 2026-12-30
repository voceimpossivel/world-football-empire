-- Obras: o clube dono do estádio paga à vista para ter mais lugares; parte da casa fica fechada até a entrega.
CREATE TABLE infrastructure.work (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL, stadium_id bigint NOT NULL, club_id bigint NOT NULL,
  seats int NOT NULL CHECK (seats > 0), closed_seats int NOT NULL CHECK (closed_seats >= 0),
  cost_cents bigint NOT NULL CHECK (cost_cents > 0),
  started_on date NOT NULL, ready_on date NOT NULL CHECK (ready_on > started_on), finished_on date CHECK (finished_on >= ready_on),
  FOREIGN KEY (universe_id, stadium_id) REFERENCES infrastructure.stadium (universe_id, id),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id)
);
CREATE UNIQUE INDEX one_open_work ON infrastructure.work (stadium_id) WHERE finished_on IS NULL;
CREATE INDEX work_stadium ON infrastructure.work (stadium_id, id);
CREATE INDEX work_due ON infrastructure.work (universe_id, ready_on) WHERE finished_on IS NULL;

-- Obra contratada não muda nem some: só recebe, uma vez, o dia da entrega.
CREATE FUNCTION infrastructure.work_is_record() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.finished_on IS NOT NULL OR to_jsonb(NEW) - 'finished_on' IS DISTINCT FROM to_jsonb(OLD) - 'finished_on'
    THEN RAISE EXCEPTION 'stadium work is a record' USING ERRCODE = 'integrity_constraint_violation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER work_is_record BEFORE UPDATE OR DELETE ON infrastructure.work FOR EACH ROW EXECUTE FUNCTION infrastructure.work_is_record();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON infrastructure.work FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change();
