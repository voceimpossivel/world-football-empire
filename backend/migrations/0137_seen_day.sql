-- Em mundo com hora marcada ninguém segura o dia: o último dia visto diz a quem volta desde quando contar o que perdeu.
ALTER TABLE permissions.world_member ADD COLUMN seen_day date, ADD COLUMN missed_from date;
