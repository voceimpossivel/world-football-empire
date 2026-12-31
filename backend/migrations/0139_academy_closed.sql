-- Base que a pessoa abriu pode ser fechada: a equipe e a história dela ficam, mas deixa de contar.
ALTER TABLE clubs.team ADD COLUMN closed_on date;
