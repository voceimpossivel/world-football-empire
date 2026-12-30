# Game design

A especificação V3 do dono do projeto é a referência; este documento registra decisões derivadas dela.

**Fantasia central:** decidir como dirigente e ver a consequência em campo, em qualquer categoria, por gerações.

## Ciclo da primeira fatia

Dia do clube → treino e escalação (profissional, sub-20, sub-17) → preparação → partida 3D com ajustes ao vivo → consequências (fadiga, evolução, caixa, histórico) → próximo dia.

O servidor já faz esse ciclo sozinho, sem a partida 3D. O jogo do time principal acontece ao vivo, com hora marcada, e aceita ordens. A duração do dia é ajustável por universo; falta escolher o valor do oficial, com teste de pessoas.

## O mundo hoje

- **Clubes e atletas reais.** O padrão tem 1.349 clubes de 2027: 235 do Brasil, nas Séries A a D e em dezessete estaduais, 286 dos outros nove países da Conmebol, 105 da Ásia e da Austrália, 84 da África, 48 da América do Norte e 591 da Europa. Na Europa: as duas primeiras divisões de Inglaterra, Espanha, Itália, Alemanha, França, Portugal e Holanda, que começam na tabela real de 30/12/2026, as duas da Noruega e da Suécia, a primeira divisão de Bélgica, Turquia, Escócia, Áustria, Suíça, Grécia, Dinamarca, Tchéquia, Polônia, Croácia, Hungria, Ucrânia, Sérvia e Romênia, no formato de cada uma, 37 clubes de divisões mais baixas e os de outros países, nos torneios da Uefa; os 37 ainda estavam nas copas nacionais, jogadas a partir dos confrontos reais. São 4.675 profissionais com nome verdadeiro: 1.959 do Brasil e 2.716 da primeira divisão de Inglaterra, Espanha, Itália, Alemanha, França, Holanda e Portugal; atributos, salários e quase toda a base são gerados pela semente; o sub-20 de cinco clubes tem 103 atletas reais, todos com 18 anos ou mais. Fontes e limites em [DADOS_REAIS](DADOS_REAIS.md).
- **Mundo inventado** continua disponível, com 6 países, 168 clubes e 13.776 atletas. Nos dois, a mesma semente dá o mesmo mundo.
- **Temporada é o ano civil.** Ligas de fevereiro a novembro, em turno e returno, com acesso e descenso. Nenhuma equipe joga duas vezes no mesmo dia.
- **Empate na tabela** se resolve pelos critérios do regulamento e, no fim, por sorteio registrado. Copa empatada vai aos pênaltis na própria partida. O jogo extra com mando invertido, e o sorteio se empatar de novo, só valem se a partida não jogou a disputa.
- **Copa nacional** todo ano, em cada país, com todos os clubes das divisões. Os mais fortes folgam na primeira fase quando o número não é potência de dois. O servidor já joga torneios em fases, inclusive entre países, e as Séries A, B, C e D já são disputadas assim no mundo real. A última divisão se completa com clubes sem divisão, por reputação; no Brasil de verdade, as vagas da Série D vêm dos estaduais, e essa ligação ainda não existe no jogo.
- **Copa do Brasil e Supercopa** substituem a copa nacional no mundo real. Em 2027, os 128 clubes e o caminho de cada um são os reais. Nos anos seguintes, a Série A entra na 5ª fase e os outros 108 lugares vão para quem está melhor nas divisões, porque os estaduais do jogo ainda não dão vaga. A Supercopa reúne o campeão da Série A e o da Copa do Brasil; se for o mesmo, joga o vice da Série A. A 1ª fase da Copa do Brasil fica em 13 de janeiro, uma semana depois da real, porque o mundo começa no dia 10. As Séries A, B e C deixam livres as datas da Copa a partir da 5ª fase, como no calendário da CBF. O prêmio de cada fase divide a mesma verba entre quem chegou a ela.
- **Estaduais.** Dezessete são jogados no mundo real, entre janeiro e março, com os clubes de 2027: Paulista, Carioca, Mineiro, Gaúcho, Paranaense, Catarinense, Baiano, Cearense, Goiano, Pernambucano, Paraense, Maranhense, Sul-Mato-Grossense, Potiguar, Paraibano, Capixaba e Alagoano. Ficam com os domingos, e o Brasileirão com o meio da semana. Quem cai dá lugar ao clube de maior reputação do estado que ficou de fora, porque as divisões de acesso não são jogadas; sem ninguém de fora, continua. O título estadual rende prêmio e notícia, mas não muda a reputação. Faltam Acre, Amapá, Amazonas, Mato Grosso, Piauí, Rondônia, Roraima, Sergipe, Tocantins e o Distrito Federal: não achamos o regulamento de 2027 deles.
- **Ligas dos vizinhos.** Argentina, Uruguai, Chile, Colômbia, Equador, Peru, Paraguai, Bolívia e Venezuela jogam a primeira divisão com o formato de cada uma. Todos, menos Bolívia e Venezuela, jogam também a segunda, com acesso e queda. Só o time principal existe, com elenco inventado. Onde a vida real usa a média dos últimos anos para o rebaixamento, o jogo usa a tabela do ano. Na Bolívia e na Venezuela **ninguém cai**: a segunda boliviana é uma copa regional, e a lista venezuelana de 2027 não foi achada. Onde a liga dá dois títulos por ano (Colômbia e Paraguai), o campeão registrado é o do segundo semestre, e o do primeiro fica com a vaga na Libertadores.
- **Segundas divisões fora da Europa.** Dez países: Argentina, Uruguai, Chile, Colômbia, Equador, Peru, Paraguai, Noruega, Suécia e Coreia do Sul. Nos três últimos, um mata-mata entre um clube de cada divisão decide mais um lugar. Equipes filiais do Equador e do Peru jogam, mas não sobem, e a vaga passa ao seguinte. Ninguém cai da segunda divisão, porque a terceira não é jogada. Um mundo criado antes disto continua só com a primeira.
- **Libertadores e Sul-Americana** são jogadas todo ano. Em 2027, os clubes e o caminho de cada um são os reais. Quem perde na fase 3 da Libertadores vai aos grupos da Sul-Americana, e os terceiros dos grupos vão ao playoff dela. Nos anos seguintes, os dois campeões entram direto nos grupos da Libertadores, sem gastar vaga do país; o Brasil tem mais 7 vagas, a Argentina 6 e os outros oito países 4 cada, com 5, 5 e 2 direto nos grupos. A ordem em cada país é: campeão da liga, outros títulos que dão vaga (Copa do Brasil, Apertura e Clausura, e na Bolívia os finalistas da copa, depois do vice) e a classificação do ano. O vice da Copa do Brasil fica com uma vaga nas fases prévias. A Sul-Americana leva os 6 seguintes do Brasil e da Argentina e os 4 seguintes dos demais. Os potes seguem a reputação do jogo, e não o ranking da Conmebol. As datas do meio da fase de grupos são suposição.
- **Recopa Sul-Americana** é jogada todo ano, em fevereiro, entre os campeões da Libertadores e da Sul-Americana do ano anterior, com a volta na casa do primeiro. Em 2027, Boca Juniors x Palmeiras em 18 de fevereiro e a volta no dia 25, como na vida real. A data dela é fixa: são os jogos dos dois clubes nos torneios do país que mudam de dia. Se uma das copas não acabou no ano, não há Recopa. Empate na soma vai aos pênaltis, sem prorrogação.
- **Datas e adiamentos.** As 38 rodadas da Série A de 2027 ficam nas datas-base que a CBF publicou em 19/12/2026; os confrontos são sorteados, não os da tabela real. Quando dois jogos caem juntos, a copa nacional e o torneio continental ficam na data, e o jogo da liga é adiado; o da primeira fase do estadual pode ser adiado ou antecipado. O mata-mata do estadual também passa à frente da liga. Um clube ocupado só tira o próprio jogo da data-base, não a rodada. O descanso mínimo é de três dias. **Limite:** um jogo adiado na 3ª fase da Copa do Brasil atrasa a 4ª fase inteira, que é sorteada só quando a anterior acaba; em uma simulação de 2027, ela foi jogada de 8 a 14 dias depois.
- **Zonas da tabela.** `getStandings` diz o que cada faixa de colocações dá: título, fase seguinte, acesso, queda e vagas continentais, tudo tirado do regulamento, mais a tabela anual de quem a usa. Na Série A, a faixa da Sul-Americana (6º ao 11º) vem com `certain: false`, porque muda com os campeões das copas. As vagas continentais dos vizinhos ainda não aparecem na tabela.
- **Campeonatos reais.** Os regulamentos estão escritos em `backend/src/modules/competitions/regulations.ts`, `states.ts` e `south-america.ts`, cada um com as fontes e a lista do que ainda difere do real (`simplified`):

  | Campeonato | Clubes | Formato no jogo |
  |---|---|---|
  | Série A 2027 | 20 | pontos corridos; 4 caem |
  | Série B 2027 | 20 | pontos corridos; 2 sobem direto e 2 pelo playoff de 3º a 6º, sem pênaltis |
  | Série C 2027 | 24 | turno único, dois quadrangulares, final; 4 sobem e 2 caem |
  | Série D 2027 | 96 | 16 grupos regionais e mata-mata; 6 sobem (fases finais pelo regulamento de 2026) |
  | Série C 2028 | 28 | **suposição**: o formato de 2027 com 28 clubes, 4 sobem e 6 caem, porque o regulamento ainda não saiu |
  | Copa do Brasil 2027 | 128 | nove fases; jogo único até a 4ª e na final |
  | Supercopa 2027 | 2 | jogo único |
  | Paulista 2027 | 16 | 8 rodadas em potes, tabela única; quartas, semifinal e final em jogo único; 2 caem |
  | Carioca 2027 | 12 | dois grupos que se cruzam; quartas e final em jogo único; quadrangular derruba 1 |
  | Mineiro 2027 | 12 | dois grupos que se cruzam; mata-mata em ida e volta; caem as 2 piores campanhas |
  | Gaúcho 2027 | 12 | dois grupos que se cruzam; quartas em jogo único; quadrangular derruba 2 |
  | Paranaense 2027 | 12 | dois grupos que se cruzam; mata-mata em ida e volta; dois confrontos derrubam 2 |
  | Catarinense 2027 | 10 | **suposição**: o formato de 2026 com 10 clubes; o regulamento de 2027 não foi encontrado |
  | Baiano 2027 | 10 | turno único; semifinal e final em jogo único; 2 caem |
  | Cearense 2027 | 10 | turno único; semifinal em jogo único e final em ida e volta; 2 caem |
  | Goiano 2027 | 12 | três grupos que se cruzam, tabela única; quartas em jogo único; o último cai e o 10º e o 11º se enfrentam |
  | Pernambucano 2027 | 10 | turno único; os 2 primeiros vão à semifinal; mata-mata em ida e volta; 2 caem |
  | Paraense 2027 | 12 | dois grupos que se cruzam, tabela única; quartas e semifinal em jogo único, final em ida e volta; 2 caem |
  | Maranhense 2027 | 8 | turno único; semifinal e final em ida e volta; 1 cai |
  | Sul-Mato-Grossense 2027 | 10 | turno único; os 2 primeiros vão à semifinal; mata-mata em ida e volta (**suposição**); 2 caem |
  | Potiguar 2027 | 8 | turno único; os 2 primeiros vão à semifinal; mata-mata em ida e volta; 2 caem |
  | Paraibano 2027 | 10 | turno único; semifinal em ida e volta, com árbitro de vídeo, e final em jogo único; 2 caem |
  | Capixaba 2027 | 10 | turno único; mata-mata em ida e volta desde as quartas, em que o empate classifica o de melhor campanha; 2 caem |
  | Alagoano 2027 | 8 | turno único; semifinal e final em ida e volta; 1 cai (vagas e queda pelo **regulamento de 2026**) |
  | Libertadores 2027 | 47 | três fases prévias, 8 grupos, mata-mata |
  | Sul-Americana 2027 | 56 | fase nacional, 8 grupos, playoff com os terceiros da Libertadores |
  | Recopa Sul-Americana 2027 | 2 | ida e volta; o campeão da Libertadores decide em casa |
  | Argentina 2027 | 30 | 29 rodadas cortadas em Apertura e Clausura, cada um com mata-mata; a tabela anual dá o campeão da liga |
  | Uruguai 2027 | 16 | Apertura, Clausura e decisão com o líder da tabela anual (**decisão de 2026**); Copa de la Liga antes |
  | Chile 2027 | 16 | turno e returno (**formato de 2026**) |
  | Colômbia 2027 | 20 | dois campeonatos por ano: turno único, dois quadrangulares e final |
  | Equador 2027 | 16 | turno e returno; repescagem do 5º ao 12º e mata-mata |
  | Peru 2027 | 18 | Apertura, Clausura e mata-mata com os 4 melhores do ano (**formato de 2026**) |
  | Paraguai 2027 | 12 | Apertura e Clausura, em turno e returno, dois campeões |
  | Bolívia 2027 | 16 | torneio por grupos no primeiro semestre e liga no segundo (**ainda depende de aprovação**) |
  | Venezuela 2027 | 14 | Apertura e Clausura com mata-mata; final entre os dois campeões |
  | Copa do Mundo 2026 | 48 | 12 grupos, 8 melhores terceiros |

- **Regras de cada campeonato para os atletas:** o terceiro amarelo tira do jogo seguinte do mesmo campeonato, e o vermelho também. Dois amarelos no mesmo jogo valem como vermelho e não entram na série. O que muda por regulamento:

  | Campeonato | Amarelos | A contagem recomeça | Banco | Estrangeiros por jogo |
  |---|---|---|---|---|
  | Série A | 3 | não | 12 | 8 |
  | Séries B, C e D, Supercopa | 3 | não | 12 (não confirmado) | sem limite (não confirmado) |
  | Estaduais | 3 (não confirmado) | não | 12 (não confirmado) | sem limite (não confirmado) |
  | Copa do Brasil | 3 | depois da 4ª e da 7ª fase | 12 (não confirmado) | sem limite (não confirmado) |
  | Libertadores e Sul-Americana | 3 | antes da semifinal | 12 (não confirmado) | sem limite |
  | Recopa Sul-Americana | 3 (não confirmado) | não | 12 (não confirmado) | sem limite (não confirmado) |
  | Ligas dos nove vizinhos | 5 (não conferido) | não | 12 (não conferido) | sem limite (não conferido) |
  | Copa do Mundo | 2 | depois dos grupos e das quartas | 15 (não confirmado) | não se aplica |

  Ligas e copas do mundo atual, sem regulamento próprio, usam 3 amarelos e banco de 7. Suspensão que sobra no fim do campeonato não passa para a edição seguinte. O limite de estrangeiros cede se faltar gente para formar onze ou goleiro.
- **Prorrogação e pênaltis** são jogados pelo motor, com os atletas em campo, no último jogo de cada confronto, já somada a ida. Vão direto aos pênaltis: Copa do Brasil, Supercopa, estaduais, ligas dos vizinhos, fases da Libertadores e da Sul-Americana e as copas sem regulamento próprio. Têm prorrogação antes: as finais da Libertadores e da Sul-Americana, a volta da Recopa e o mata-mata da Copa do Mundo. Nos acessos das Séries B e D passa a melhor campanha, sem disputa. O sorteio antigo só vale para a partida que o motor não levou à disputa, como as de regras anteriores.
- **Seleções (primeira parte).** Cada país do mundo real tem uma seleção principal masculina. Sete dias antes de cada data FIFA de 2027 (22 a 30 de março, 7 a 15 de junho, 20 de setembro a 5 de outubro, 8 a 16 de novembro; nos outros anos, as mesmas semanas) saem 26 convocados: três goleiros, nove defensores, oito meias e seis atacantes, os melhores aptos de cada setor, com um mínimo por posição (dois laterais de cada lado, quatro zagueiros, dois volantes, um ponta de cada lado, dois centroavantes). País com menos de 60 profissionais aptos não convoca. As seleções jogam amistosos entre si, com rivais de força parecida, e o convocado não joga pelo clube no período. Em 2027 as da Europa disputam também as finais da Liga das Nações e as eliminatórias da Euro 2028 (`docs/SELECOES.md`). **Limites:** nos outros continentes só há amistosos; a API mostra seleções, convocados e jogos, mas ainda não há tela nem como assistir a eles; a seleção não tem treinador próprio nem notícia; o atleta só serve ao país registrado; o elenco vem dos atletas do jogo, boa parte inventados fora do Brasil.
- **Faltam:** listas de inscritos com trocas por fase, os outros estaduais e as divisões de acesso, regionais e outras copas dos vizinhos, Intercontinental, Mundial de Clubes (formato de 2029 ainda não oficial), Copa do Mundo e os torneios de seleções dos outros continentes, e os demais países.
- **Reputação muda uma vez por ano** com resultados e dívidas; não há pontos para todos: subir é passar alguém. Ver ECONOMY.
- **Notícias** contam só o que aconteceu, em três idiomas. Elas ainda não mudam nada no jogo.
- **Estádio.** Cada clube real joga na casa real dele, própria, administrada ou alugada. Quem administra decide propostas de show, que rendem dinheiro e tiram o futebol do estádio por alguns dias; o mandante pode levar um jogo a outro estádio, pagando aluguel. Dados, regras e limites em `docs/ESTADIOS_REAIS.md`.
- **Ídolos em cargos.** Quem gere os cargos do clube pode chamar um ídolo vivo dele para embaixador (público em casa até 3% maior, sem passar da lotação) ou coordenador da base (ambiente de evolução 5% melhor nas equipes de base, por semana inteira no cargo). O cargo começa no dia seguinte, acaba no fim de um mês e custa meses inteiros. O embaixador custa cerca de 10% mais do que rende a um clube em campanha comum: só compensa a quem enche o estádio. Clube da IA não chama ninguém. É ficção: a pessoa real não ocupa o cargo nem autorizou o uso do nome, e a tela precisa dizer isso. Duas pessoas de mesmo nome contam como uma.
- **Clubes de IA** escalam, renovam, promovem, compram e vendem conforme um perfil de clube. Cada clube tem um treinador (de verdade em 39 dos 40 clubes reais, inventado nos demais; estilo e reputação são sempre do jogo) com estilo (equilibrado, posse, pressão, contra-ataque ou jogo pelos lados), que escolhe formação, instruções e até três trocas antes do jogo, só com o que um rival poderia saber. Ele ainda não reage ao placar, não é demitido e não muda de clube. Não há dirigente de IA como pessoa.
- **Um clube por pessoa em cada universo.** Pode-se assumir um clube livre do universo oficial ou entrar em outro por convite aceito.

## O dia a dia do elenco

`GET /v1/teams/{teamId}/squad-life` reúne o que quem treina precisa ver, e quatro ações mudam o grupo. Regras em `src/modules/squad/rules.ts`; os números são **suposições de projeto**.

- **Moral explicada.** Cada atleta mostra as partes da própria moral: fase da equipe, minutos, papel, conversas, braçadeira e o quanto o capitão segura.
- **Fase da equipe.** Vale a surpresa: o placar contra o que a diferença de reputação costuma dar. O que se espera saiu de 3.269 jogos do mundo real com o motor (`bench/mood-lab.ts`): quem tem 20 pontos ou mais de vantagem faz 69% dos pontos possíveis, com empate valendo meio, e não os 91% que a conta antiga esperava; por isso os clubes grandes viviam em baixa mesmo ganhando. Vencer ou perder por um gol pesa menos do que por três.
- **Papel combinado** (peça-chave, titular, rodízio, reserva ou promessa). Prometer mais do que ele se acha anima na hora e cobra minutos depois. Rebaixar abate, e ele só aceita metade da redução. Um papel novo só depois de 30 dias.
- **Conversas** (elogiar, cobrar, encorajar, explicar): três por semana em cada equipe e uma a cada 14 dias com o mesmo atleta. O efeito depende do momento, passa em 28 dias e perde força quando o assunto se repete. Cada atleta responde melhor a um assunto, que só aparece depois da primeira conversa.
- **Capitão.** Calma, experiência e tempo de clube fazem um líder, que segura até um quarto da moral ruim da equipe. Quem perde a braçadeira se abate.
- **Teto.** Papel, conversas e braçadeira, juntos, mexem no máximo 0,25 na moral, de -1 a 1. Conversar não substitui jogar bem.
- **Consequências.** A moral vai a campo, muda a evolução da semana em até 10% e pesa no salário pedido na renovação.
- **Adaptação.** Quem sobe da base com até 21 anos passa e se posiciona pior no começo, até 6%. O efeito some em 180 dias ou 1.350 minutos.
- **Comissão técnica** (`GET /v1/clubs/{clubId}/crew`). Quem gere cargos contrata, por mês, um preparador físico (1 a 3 pontos a mais de recuperação por noite, de meio em meio conforme o nível, em todas as equipes), um fisioterapeuta (4% a 20% menos tempo fora e menos recaída) e um auxiliar (evolução do profissional 1% a 5% melhor). São pessoas inventadas, de nível 1 a 5, com três candidatos por função a cada mês; clube de mais nome atrai gente melhor.
- **Estatísticas do atleta** (`GET /v1/players/{playerId}/stats` e `GET /v1/teams/{teamId}/stats`). O motor conta por atleta e o servidor guarda por partida: minutos, gols, assistências, chutes, passes, desarmes, interceptações, faltas, defesas, gols sofridos com ele em campo, distância e cartões. A nota vai de 0 a 10, parte de 6,55 e só existe a partir de 10 minutos; compara o volume com o normal da função. Em 120 partidas do motor com elencos reais, a média ficou perto de 6,7, quem marca perto de 8 e o melhor em campo perto de 8,4. Partidas anteriores à migração 0092 têm só o que a súmula diz: o resto vem nulo, nunca zero. Tudo é público para quem enxerga o universo.
- **Clubes de IA** não contratam comissão, não conversam nem combinam papéis; o capitão é o atleta mais indicado.

**Medido** com o motor real, só com clubes de IA (`backend/bench/squad-lab.ts`): três mundos, as mesmas sementes, a segunda temporada, 597 jogos adultos.

| | Antes | Depois |
|---|---|---|
| Titulares que entram com menos de 75% de condição | 1,3% | 0,3% |
| Desvio da moral dos titulares; pior caso | 0,27; -1 | 0,23; -0,8 |
| Lesões em jogo por mil horas | 33,0 | 32,5 |
| Pontos ganhos por atleta de até 23 anos no ano | 1,40 | 1,41 |
| Gols por jogo; vitórias do mandante | 2,30; 42,9% | 2,21; 40,2% |

As diferenças de lesões, gols e mando cabem no acaso desta amostra. O efeito de uma pessoa usando papel, conversa e plano individual durante uma temporada ainda não foi medido.

## Quem decide o quê no clube

| Papel | Pode |
|---|---|
| Proprietário | tudo no clube, inclusive cargos e transferir a propriedade |
| Treinador | ver elenco, escalar, treinar e comandar a partida, em todas as categorias |
| Diretor esportivo | ver elenco e contratos, negociar atletas, renovar, dispensar, contratar livres, emprestar e mover entre equipes; investir na base e fazer peneiras |
| Diretor financeiro | finanças; vê contratos e negociações; investir na base |
| Coordenador da base | ver elenco, escalar e treinar as equipes de base; mover atletas entre elas; fazer peneiras |

**Silêncio não é decisão.** O jogo não aceita, recusa nem vende nada em nome de um clube com pessoa. As exceções existem para o mundo não parar: completar uma escalação com vagas e renovar o mínimo de contratos na virada do ano. A prévia da virada mostra isso antes, e dá tempo de decidir diferente.

## Regras de projeto

1. Toda tela mostra dados da simulação. Sem número decorativo.
2. Toda decisão tem custo ou renúncia visível.
3. Incerteza é mostrada como incerteza: potencial é faixa, volta de lesão é previsão, nível de atleta alheio é aproximado.
4. A partida é explicável: o jogador consegue descobrir por que sofreu o gol.
5. Nomes de clubes e atletas são reais, por decisão da pessoa em 29/12/2026. Escudos, só os que constam como domínio público, com aviso de marca registrada. Fotos, só as de licença livre no Wikimedia Commons, com crédito e baixadas à parte; o direito de imagem do atleta não está liberado. Uniformes e outras marcas oficiais não entram. Nada licenciado é presumido.
6. Sem vantagem paga.

## Perguntas que a fatia precisa responder

- Mudar a tática produz diferença perceptível em cinco minutos?
- Assistir ao sub-17 é interessante sem conhecer os atletas?
- Quanto tempo real uma semana do clube deve ocupar?
