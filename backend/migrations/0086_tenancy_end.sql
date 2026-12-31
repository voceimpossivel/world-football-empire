-- Quem manda no estádio pode encerrar o contrato de um inquilino, com aviso: no dia marcado ele passa a jogar em outro lugar.
CREATE TABLE infrastructure.tenancy_end (
  club_id bigint NOT NULL, stadium_id bigint NOT NULL, universe_id bigint NOT NULL,
  to_stadium_id bigint NOT NULL, ordered_on date NOT NULL, ends_on date NOT NULL CHECK (ends_on > ordered_on), done_on date,
  PRIMARY KEY (club_id, stadium_id),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, stadium_id) REFERENCES infrastructure.stadium (universe_id, id),
  FOREIGN KEY (universe_id, to_stadium_id) REFERENCES infrastructure.stadium (universe_id, id)
);
