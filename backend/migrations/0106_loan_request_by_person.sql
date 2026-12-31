-- Pedido de empréstimo feito por uma pessoa a outra. Só com este sim dela o dono pode mandar o atleta para um clube de pessoa.
ALTER TABLE transfers.loan_request ADD COLUMN by_person boolean NOT NULL DEFAULT false;
