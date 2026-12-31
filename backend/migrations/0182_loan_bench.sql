-- Entre pessoas, um clube pode pegar emprestado quem só ficaria no banco: a decisão é de quem cede.
ALTER TABLE transfers.loan DROP CONSTRAINT loan_role_check, ADD CONSTRAINT loan_role_check CHECK (role IN ('starter', 'rotation', 'bench'));
