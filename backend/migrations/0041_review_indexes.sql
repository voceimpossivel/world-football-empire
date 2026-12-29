-- A opinião de um clube sobre o potencial dos seus atletas é lida a cada dia de mercado, com o universo travado.
-- A tabela ganha uma linha por jovem e mês: sem este índice a leitura percorre todos os anos de história.
CREATE INDEX potential_estimate_club ON academy.potential_estimate (club_id, estimated_on);
-- Igual a event_type, criado depois com as mesmas colunas: cada evento pagava os dois.
DROP INDEX platform.event_by_type;
