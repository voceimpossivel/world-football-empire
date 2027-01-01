-- O aluguel de um inquilino pode ser combinado entre os dois lados, em vez da parte de costume da bilheteria. Uma proposta espera resposta por alguns dias.
CREATE TABLE infrastructure.rent_deal (
  club_id bigint NOT NULL, stadium_id bigint NOT NULL, universe_id bigint NOT NULL,
  permille int CHECK (permille BETWEEN 150 AND 500), -- nulo: o aluguel de costume
  offer_permille int CHECK (offer_permille BETWEEN 150 AND 500), offer_by bigint, answer_by date,
  -- A proposta respondida fica, para quem propôs saber o resultado.
  accepted boolean, answered_on date,
  CHECK ((accepted IS NULL) = (answered_on IS NULL) AND (accepted IS NULL OR offer_permille IS NOT NULL)),
  PRIMARY KEY (club_id, stadium_id),
  CHECK ((offer_permille IS NULL) = (offer_by IS NULL) AND (offer_permille IS NULL) = (answer_by IS NULL)),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, offer_by) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, stadium_id) REFERENCES infrastructure.stadium (universe_id, id)
);
