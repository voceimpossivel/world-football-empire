# Game design

A especificação V3 do dono do projeto é a referência; este documento registra decisões derivadas dela.

**Fantasia central:** decidir como dirigente e ver a consequência em campo, em qualquer categoria, por gerações.

## Ciclo da primeira fatia

Dia do clube → treino e escalação (profissional, sub-20, sub-17) → preparação → partida 3D com ajustes ao vivo → consequências (fadiga, evolução, caixa, histórico) → próximo dia.

O servidor já faz esse ciclo sem a partida 3D. Falta decidir quanto tempo real dura um dia do mundo.

## O mundo hoje

- **Universo gerado por semente**, só com nomes fictícios. O padrão tem 6 países, 168 clubes em duas divisões e 10.752 atletas. A mesma semente dá o mesmo mundo.
- **Temporada é o ano civil.** Ligas de fevereiro a novembro, em turno e returno, com acesso e descenso. Nenhuma equipe joga duas vezes no mesmo dia.
- **Empate na tabela** se resolve pelos critérios do regulamento e, no fim, por sorteio registrado. Copa empatada tem jogo extra com mando invertido; novo empate, sorteio. As copas funcionam, mas o gerador ainda não cria nenhuma.
- **Clubes de IA** escalam, renovam, promovem, compram e vendem conforme um perfil de clube. Não há treinador nem dirigente de IA como pessoa.
- **Um clube por pessoa em cada universo.** Pode-se assumir um clube livre do universo oficial ou entrar em outro por convite aceito.

## Quem decide o quê no clube

| Papel | Pode |
|---|---|
| Proprietário | tudo no clube, inclusive cargos e transferir a propriedade |
| Treinador | ver elenco, escalar, treinar e comandar a partida, em todas as categorias |
| Diretor esportivo | ver elenco e contratos, negociar atletas |
| Diretor financeiro | finanças; vê contratos e negociações |
| Coordenador da base | ver elenco, escalar e treinar as equipes de base |

**Silêncio não é decisão.** O jogo não aceita, recusa nem vende nada em nome de um clube com pessoa. As exceções existem para o mundo não parar: completar uma escalação com vagas e renovar o mínimo de contratos na virada do ano.

## Regras de projeto

1. Toda tela mostra dados da simulação. Sem número decorativo.
2. Toda decisão tem custo ou renúncia visível.
3. Incerteza é mostrada como incerteza: potencial é faixa, volta de lesão é previsão, nível de atleta alheio é aproximado.
4. A partida é explicável: o jogador consegue descobrir por que sofreu o gol.
5. A fatia usa apenas nomes, escudos e uniformes fictícios. Nada licenciado é presumido.
6. Sem vantagem paga.

## Perguntas que a fatia precisa responder

- Mudar a tática produz diferença perceptível em cinco minutos?
- Assistir ao sub-17 é interessante sem conhecer os atletas?
- Quanto tempo real uma semana do clube deve ocupar?
