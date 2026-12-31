# Progresso

Atualizado em 29/12/2026. Uma etapa só é concluída pelos nove critérios da seção 46.

**Concluídas: 0 de 60.** Parte de muitas já existe no servidor; o que falta em cada uma está abaixo.

| Primeira missão (seção 50) | Estado |
|---|---|
| 1 a 4. Ambiente, ferramentas, Unreal, limitações | feito; falta o modelo da placa, RAM e disco do PC Windows |
| 5 a 7. Arquitetura, comunicação, autoridade | definidas; autoridade e ordem de comandos testadas por HTTP local, não em rede real |
| 8. Dados essenciais | modelo criado e testado no PostgreSQL 16 |
| 9. Plano da fatia | em ROADMAP |
| 10. Etapa 01 | iniciada |

## Etapa 01

- [x] Módulos, dependências e eventos em contrato verificado por teste
- [x] Limites entre módulos no código e no banco
- [x] Núcleo de simulação com tempo fixo e replay
- [x] Primeira medição de custo por tick e tamanho de snapshot
- [x] Contrato de API versionado (`docs/api/v1/`) e política de erros
- [x] Integração contínua no GitHub, em Linux e Windows
- [x] Hash de referência conferido no Windows (MSVC), idêntico ao do Linux
- [ ] Revisão do dono do projeto

## Etapa 02

- [x] Entrada por provedor OpenID Connect, com assinatura, emissor, público, validade e uso único conferidos
- [x] Sessões com expiração, lista de aparelhos e revogação imediata
- [x] Perfil com apelido único
- [x] Presença visível entre administradores do mesmo clube
- [x] Exportar e apagar a conta
- [x] Limite de tentativas, em memória, para um processo
- [x] Provedor escolhido: Supabase Auth, projeto criado em São Paulo no plano gratuito
- [ ] Login de ponta a ponta com o provedor real; as chaves públicas dele ainda não foram conferidas
- [x] Tela de entrada, criação de conta e recuperação de senha (testadas com provedor local, não com o Supabase real)
- [ ] Ambiente publicado com HTTPS

## Falta em cada etapa

**Falta em todas as 60, sem exceção:** a revisão da pessoa, a tela integrada (ou o cliente 3D, nas etapas de campo) e uma demonstração. As que dependem de conta também esperam o **login real, que nunca foi testado**. A tabela diz só o que falta além disso. O que existe tem código e testes em `backend/` ou `sim-core/`.

| Etapa | Existe | Falta |
|---|---|---|
| 01 Arquitetura | módulos, contratos e limites verificados por teste | só a revisão da pessoa |
| 02 Infraestrutura online | contas, sessões e presença | login real, tela de entrada e HTTPS (lista acima) |
| 03 Banco de dados | modelo do mundo, chaves por universo, regras no banco, migrações conferidas | tabelas de funcionários, infraestrutura e torcida, que nascem com suas etapas |
| 04 Persistência | eventos com efeito único, cópia e restauração conferidas, queda do banco e do servidor, retomada da partida ao vivo, universo vivido exportado e importado | cópia automática e recuperação para um instante, no ambiente publicado |
| 05 Universo geográfico | gerador por semente: confederações, países, ligas e divisões; acesso e descenso; copa nacional | torneios entre países; federações como instituição |
| 06 Clubes | identidade, reputação que muda com os resultados, perfil, estádio, três equipes, finanças, cargos e histórico | departamentos, estrutura do clube e outras categorias |
| 07 Jogadores | 13.776 no padrão: atributos, contratos e histórico; renovar, mover, dispensar e contratar livre | personalidade |
| 08 Competições | ligas, copa nacional todo ano, desempates, calendário com no máximo um jogo por equipe por dia; torneios em fases com regulamentos reais: Brasil, dezessete estaduais, nove ligas da Conmebol, 14 da Europa, Libertadores e Sul-Americana; prazo de inscrição; suspensão por cartões em todas as competições | listas de inscritos; seleções; os demais campeonatos; suspensão por cartão |
| 09 Mundo persistente | o servidor anda sozinho no ritmo de cada universo; relógio que resiste a quedas em qualquer fase | escolher o ritmo oficial; anos do universo padrão com o motor real |
| 10 Interface principal | telas em React em `web/`, inclusive contratos, copas, notícias e prazos (ver Etapa 10) | login real, uso por pessoas, painéis configuráveis |
| 11 a 14 Unreal, estádios, jogadores 3D, locomoção | partida em 3D no navegador, ao vivo e na repetição (`web/src/match3d`) | revisão da pessoa, medida em aparelhos reais, estádios diferentes; Unreal |
| 15 a 20 Bola, domínio, passes, dribles, finalizações, goleiros e arbitragem | futebol completo no motor, sem gráficos (seção abaixo) | calibração, repertório de dribles; 3D |
| 21 e 22 IA individual e coletiva | decisão por valor estimado; formação, linha, largura e intensidade | corrigir a fraqueza do jogo direto; treinador de IA que lê o jogo além do placar |
| 23 Editor tático | escalação, formação e ordens na interface, antes e durante o jogo | funções por jogador e jogadas ensaiadas |
| 24 Adaptação adversária | nada | tudo |
| 25 Atributos e personalidade | efeito de cada atributo medido | peso para os que decidem pouco; personalidade |
| 26 Fadiga e condição mental | cansaço no jogo e na semana | condição mental |
| 27 Entrosamento | nada | tudo |
| 28 a 30 Servidor, comandos, sincronização | servidor autoritativo, ordens simultâneas, retomada e replay; jogo do calendário ao vivo | rede real, cliente 3D e pessoas |
| 31 Gestão profissional | escalação, ordens, treino, contratos e elenco por papel; prévia da virada | uso por pessoas |
| 32 Estrutura de base | sub-20, sub-17 e sub-15 com ligas em toda divisão e copas, promoção, nova geração, proteção de menores; a pessoa move, renova, investe, faz peneiras e empresta | categorias abaixo do sub-15, reservas e telas |
| 33 Partidas juvenis | jogadas no mesmo motor, com limite de idade | regras próprias por categoria |
| 34 Jogos assistíveis da base | replay sem 3D | base ao vivo e em 3D |
| 35 Treinamento 3D | plano semanal com efeito, sem 3D | sessões e exercícios |
| 36 Desenvolvimento | evolução semanal, perfil oculto, treino, condição, estimativas por clube | efeito de treinadores, instalações e motivação; anos com o motor real |
| 37 Scouting | visão aproximada de atletas alheios | olheiros, regiões e relatórios |
| 38 Medicina | lesões por carga, previsão, reincidência, falta de atletas | departamento médico, prevenção e tratamento; taxas com base em estudo |
| 39 Finanças | razão, receitas, despesas, fechamento mensal, extrato e acordo de dívida, que corrigiu o atraso sem fim | orçamento, planejamento e impostos; medir com o motor real |
| 40 Infraestrutura e comercial | bilheteria, patrocínio e manutenção por regra; estádios reais com dono, aluguel entre clubes e shows | obras, departamentos e contratos comerciais |
| 41 IA dos clubes | escalação, renovações, promoções e mercado por perfil; folha que acompanha porte e dívidas | treino, estrutura e planos de longo prazo; efeito medido por anos com o motor real |
| 42 IA de treinadores e dirigentes | um treinador por clube, com estilo, que escolhe formação, instruções e trocas antes de cada jogo e guarda os motivos | reação ao placar, demissão, mercado de treinadores, peso da reputação e dirigentes |
| 43 Mercado global | compra e venda definitivas, janelas, contrapropostas, sigilo, faixa de preço, teto de folha, livres | empréstimo entre clubes da IA, cláusulas, agentes e parcelas |
| 44 Agentes e empréstimos | empréstimo de atleta de uma pessoa a clube da IA do país, com volta antecipada | agentes, cláusulas, parcelas, opção de compra e empréstimos da IA |
| 45 Economia | receitas, salários e juros com regras e laboratório | inflação e cenário que muda; longo prazo com o motor real |
| 46 Multiplayer competitivo | partida oficial ao vivo entre clubes de pessoas, no servidor | ligas e copas de pessoas, rankings, pareamento; rede real |
| 47 Clubes cooperativos | cinco papéis, convite com aceite, transferência do clube, auditoria | tarefas e avisos entre administradores; teste com pessoas |
| 48 Social | nada | tudo |
| 49 Imprensa e torcida | notícias só de fatos gravados, em três idiomas; reputação | torcida, entrevistas, rumores e reações |
| 50 História | títulos, acessos, quedas, posições e reputação por temporada | recordes, gerações e museus |
| 51 a 53 Carreiras e seleções | convocação e amistosos das seleções principais nas datas FIFA, com API e sem tela | eliminatórias, torneios, seleções de base e femininas, treinador de seleção, carreiras |
| 54 Futebol feminino | o banco aceita as categorias | criar clubes, atletas e ligas; calibrar |
| 55 Expansão mundial | número de países e divisões ajustável ao criar o universo | mais países em uso e medidos |
| 56 Governança e economia avançada | nada | tudo |
| 57 IA contextual | nada; as notícias usam modelos fixos | tudo |
| 58 Editor e comunidade | exportar e importar universo por comando | editor, conteúdo da comunidade e permissões |
| 59 Otimização, segurança e testes | carga medida em uma máquina, revisões internas, alertas | rede e máquina reais, revisão por terceiros; as pendências de SECURITY |
| 60 Lançamento | nada | tudo |

Rotas em `docs/api/v1/`; regras em DATABASE, ECONOMY, YOUTH_ACADEMY e SECURITY.

## Etapa 10

Começou antes das etapas 05 a 09 porque só depende da 02. Usa apenas dados que a API já entrega.

- [x] Design system: tema claro e escuro, alto contraste, texto de 90% a 200%, componentes de formulário, tabela, aviso e diálogo
- [x] Navegação por endereço, menu, busca de telas e atalhos; tudo utilizável só com o teclado
- [x] Português, inglês e espanhol, com o idioma gravado na conta
- [x] Conta ligada à API: apelido, aparelhos, exportação e exclusão
- [x] Clube: cargos e presença de quem administra
- [x] Resumo das equipes na visão geral: atletas, condição média, contratos acabando e situação da escalação
- [x] Escolher, assumir e deixar um clube do universo oficial
- [x] Elenco com busca, filtro e ordenação; ficha do atleta com atributos e potencial em faixa
- [x] Escalação, reservas e ordens iniciais, com conflito de versão e motivo da recusa em cada vaga
- [x] Plano de treino da próxima semana e condição física
- [x] Jogos por mês, súmula com lances e números, competições e classificação; partida sem placar aparece como sem placar
- [x] Na API: todos os campeonatos do universo com o último campeão, jogos de qualquer rodada e, por edição, artilheiros, cartões e jogos sem sofrer gol; a artilharia diz quantos gols ficaram sem autor na súmula
- [x] Partida ao vivo: placar, minuto e lances pela transmissão do servidor, com retomada depois de queda
- [x] Ordens durante a partida: formação, defesa, largura, intensidade e substituição, para quem tem o cargo
- [x] Finanças pelo razão do clube, com o caixa ao longo do tempo
- [x] Gráfico de evolução de cada atributo do atleta
- [x] Cargos e convites, mercado de transferências e lesões na interface
- [x] Notícias do clube e do mundo; situação financeira, aviso de atraso e plano de recuperação
- [x] Partida em 3D no navegador: ao vivo, melhores momentos e partida inteira, com quatro câmeras, no PC e no celular
- [x] Campo em 3D com acréscimos, prorrogação, vantagem, disputa de pênaltis, lesões e saída a pé de quem deixa o jogo (`web/test/match3d.test.ts`, `web/test/e2e/penalties3d.test.ts`)
- [x] Visual mais realista na partida em 3D (pedido de 29/12/2026): sombras, sombra da cobertura no campo, gramado, estádio com torcida, pele e tecido. Falta medir em aparelho real
- [x] Partida em 3D: jogo à noite, número nas camisas, luvas e mergulho do goleiro, corpo que inclina e cabeça que segue a bola, rede que estica, autor do gol de perto e gol em câmera lenta. Falta medir em aparelho real
- [x] Partida em 3D: corpo, rosto, cabelo e barba próprios de cada jogador, com a altura do cadastro. 3 atletas aproximados de foto com licença livre (`web/public/match3d/APARENCIAS.md`); os demais têm rosto inventado. Falta medir em aparelho real
- [ ] Estádio de cada clube na partida em 3D: `ground.ts` ergue o estádio por medidas (contorno, anéis, cobertura, pista, capacidade e lotação); faltam os dados reais e a ligação com a partida, então hoje todos usam o estádio comum
- [x] Segunda reforma da imagem da partida (pedido de 29/12/2026: "estão péssimos nada realistas"): acabamento de câmera de TV (`lens.ts`), corrida do autor do gol com os companheiros (`revel.ts`), postura natural, grama com volume de perto, torcida sentada e variada. Aparelho fraco perde acabamento e sombra, não nitidez. No celular, opções pouco usadas ficam atrás de um botão. Conferida só a olho e sem placa de vídeo; falta medir em aparelho real
- [x] Som da partida em 3D, gerado no aparelho e ligado por botão, e telões com o placar no estádio
- [x] Árbitro e assistentes na partida em 3D, com cartão e bandeira nos lances do motor; reservas no banco e técnico na área, todos figuras genéricas. A posição da arbitragem é só imagem: o motor não a simula
- [x] Revisão do VAR, com o lance repetido, e linha de impedimento no campo em 3D; aparecem quando o motor novo (PR 9) entrar
- [x] Aviso de partida em qualquer tela, no título da aba e, a pedido, pelo navegador
- [x] `scripts/play.sh`: abre banco, servidor, um mundo pequeno e a interface com um comando
- [x] Partida do calendário ao vivo, com hora marcada, quando o universo tem ritmo; sem ritmo, o dia passa de uma vez
- [x] Renovação, dispensa, mudança de equipe, atletas sem clube e prévia da próxima temporada
- [x] Copas em chave, campeões, edições anteriores e títulos do clube
- [x] Comparação de dois atletas do elenco lado a lado
- [ ] Comparação com atletas de outros clubes, painéis configuráveis e visões por cargo
- [ ] Controle de jogo, paletas para daltonismo, controles remapeáveis e legendas (seção 34)
- [ ] Teste com leitor de tela por uma pessoa e revisão dos textos em inglês e espanhol por nativos

## Futebol sem gráficos (marco F2, etapas 15 a 22, 25 e 26)

- [x] Domínio, condução, passe, finalização, desarme, cabeceio e goleiro
- [x] Gols, traves, saída de bola, lateral, escanteio, tiro de meta, impedimento, faltas, pênalti e cartões
- [x] Decisão individual por valor estimado, com erro que depende de atributos, pressão e cansaço
- [x] Partida de 90 minutos com placar, súmula e estatísticas por atleta
- [x] Elenco melhor vence mais; tática muda posição e cansaço
- [x] Faltas, cartões, distância e tempo de bola em jogo perto do observado no futebol real
- [x] Vantagem do mandante pela torcida: 46% de vitórias com casa cheia
- [x] Fôlego de entrada, ânimo durante o jogo e dia de cada atleta
- [x] Árbitro e bandeirinhas que erram, e VAR para gol, pênalti e vermelho, com a linha do impedimento na súmula
- [ ] VAR ligado pelo regulamento de cada competição (o motor já o aceita) e exibido na interface
- [x] Moral de cada atleta calculada pelo mundo
- [x] Dia a dia do elenco no servidor: treino individual, risco de lesão, papel, conversas, capitão e adaptação de quem sobe
- [x] Comissão técnica contratada, com custo e efeito
- [ ] Telas do dia a dia do elenco e da comissão; mentor para garotos; entrosamento
- [ ] Saída de bola que renda contra o jogo direto (60% contra 22%), estimativa do passe, impedimentos na frequência real, passes mais certos, mais cabeceio
- [ ] Encerrar a partida quando um time fica com menos de 7 jogadores
- [x] Efeito medido de cada atributo isolado; o drible ainda pesa pouco
- [ ] Peso para os atributos que ainda decidem pouco (ver MATCH_ENGINE)
- [ ] Vantagem de mandante visível
- [x] Lesões em campo ligadas ao departamento médico, e treinador da IA que reage ao placar e às expulsões
- [x] Placares da Série A com elencos reais perto do futebol (2,5 gols por jogo, 1,3% de goleadas por cinco ou mais)
- [ ] Cada atributo, sozinho, voltar a fazer diferença visível
- [x] Acréscimos, lei da vantagem, prorrogação e disputa de pênaltis cobrada pelos atletas
- [x] Prorrogação e pênaltis ligados pelo regulamento de cada competição
- [ ] Lesão como lance, reação do treinador de IA ao placar, posições por atleta
- [x] Depurador 2D interno (`wfe_view`)
- [ ] Lote de milhares de partidas

## Código antecipado de etapas futuras

Existe para testar a arquitetura e **não conta como etapa feita**: servidor de partida, ordens e reconexão (28 a 30, ver fase B), partida oficial entre clubes de pessoas (46), regras econômicas (45), imprensa (49) e histórico do clube (50).

## Consolidação técnica (fases A a G)

Matriz e plano em [auditoria técnica](WORLD_FOOTBALL_EMPIRE_TECHNICAL_AUDIT.md).

- [x] Fase A: hash do estado inteiro, trilha, primeira divergência, travas numéricas, versões
- [x] Fase B: checkpoint, retomada, dono único, rollback, política de ausência, transmissão ao vivo com reconexão
- [x] Fase E: soma das migrações, versão por universo, exportação e importação conferidas
- [ ] Fase G: feitos métricas, alertas em log, verificador de integridade e reforços de segurança; papel de operador, rotas e tela de operação (`/operations`, no menu de quem é operador)
- [ ] Fase C: feitos navegação, permissões, trechos de lance e arquivo de motores; câmeras e tela na partida em 3D do navegador
- [ ] Fase D: laboratório e linha de base prontos; capacidade só com o motor completo e rede real
- [ ] Fase F: pronto o medidor de equilíbrio; pronta a auditoria das decisões com a bola (ver MATCH_ENGINE); dez temporadas de mercado e trinta de dívidas e reputação em universo pequeno, com placar do motor de teste; 25 temporadas com o motor real em quatro universos pequenos (ver ECONOMY); faltam o universo padrão, 50 e 100 temporadas e as decisões de treinador e dirigentes

## Registro

- 30/12/2026: mundos de pessoas, solo ou com amigos por convite (código e link), com ritmo à mão ou com hora marcada; migração 0130. Testado no navegador com duas pessoas ao mesmo tempo, com login de teste; o login real do Supabase segue sem teste.
- 30/12/2026: 255 atletas reais com posição mais exata (Wikidata); pontas deixam de virar centroavantes, goleiro reserva não passa do titular e o sorteio dos inventados tem teto.
- 30/12/2026: jogos do mesmo dia são preparados em ordem fixa; antes, a mesma semente podia contar histórias diferentes quando um atleta servia a duas equipes no dia.
- 30/12/2026: elencos de Palmeiras, Flamengo, Botafogo, Atlético Mineiro, Atlético Goianiense, Goiás, Chapecoense e Cuiabá atualizados com voltas de empréstimo, saídas e anúncios de dezembro.
- 30/12/2026: carreira real de 3.480 atletas na ficha (clubes, jogos, gols, seleção e prêmios), da Wikidata; força das Séries A e B pelos pontos de 2024 a 2026.
- 30/12/2026: atributos dos atletas reais calculados de fatos públicos (gols, seleção, Copa, prêmios, jogos), com 1.849 fichas em `real-quality.json`; mais 113 atletas da Europa.
- 30/12/2026: títulos de 748 atletas reais na ficha (`career.titles`), do cruzamento das listas de campeões com os anos em cada clube; só os que não deixam dúvida. Clubes, jogos e gols de 2.541 atletas pela Wikipédia; posição exata de mais 1.111, segunda posição de 235 e pé de 119, com fonte.
- 30/12/2026: a moral da equipe espera do favorito o que ele faz em campo; clube grande deixou de viver em baixa.
- 30/12/2026: estatísticas e nota de cada atleta por partida e por temporada (migração 0092).
- 30/12/2026: sub-15 em todo clube com base, com liga, copa, subida ao sub-17 e nova geração.
- 30/12/2026: estádios reais (617), com dono, formato de 113 deles, aluguel entre clubes, shows e troca de estádio de um jogo, no servidor e na tela.
- 30/12/2026: comissão técnica no servidor (migração 0091).
- 30/12/2026: copas sub-20 e sub-17, e liga de base para os clubes da segunda divisão, que não jogavam.
- 30/12/2026: dia a dia do elenco no servidor (migração 0090): plano individual de treino, papel, conversas, capitão e adaptação.
- 30/12/2026: gestão da base no servidor: cinco níveis de investimento, peneiras com primeiro contrato e conselho da comissão sobre cada jovem.
- 31/12/2026: motor 0.18.0 (regras 16, estado 6): pé preferido pesa na partida e o passe entre times iguais passa de 73% para 81%.
- 31/12/2026: motor 0.16.0 (regras 14): goleadas da Série A de volta a cerca de 1,8%.
- 31/12/2026: motor 0.15.0 (regras 13): passe mais certo (73%) e gols na Série A perto de 2,6 por jogo.
- 31/12/2026: motor 0.14.0 (regras 12): drible à toa de 43 para 30 por partida; quem dribla bem arrisca mais.
- 30/12/2026: motor 0.13.0 (regras 11): menos expulsão por gol evitado e segundo amarelo de volta (0,2 vermelho por jogo na Série A).
- 30/12/2026: motor 0.12.0 (regras 10): passes pelo alto de 458 para 300 por partida, amarelado se contém (vermelhos de 0,3 para 0,2), menos impedimentos e posse dentro dos três limites.
- 30/12/2026: motor 0.11.0 (regras 9): marcador batido na corrida pode segurar o rival; faltas de 10 para 24 por jogo e amarelos de 2,6 para 3,6, com a posse dentro dos três limites.
- 30/12/2026: motor 0.10.0 (regras 8): bola mais colada ao pé, limites de posse em teste automático, gols e finalizações mais espalhados, assistência em perto de 60% dos gols, laterais que sobem, zagueiro que não perde a bola na própria área, menos carrinhos e barreira de até cinco homens.
- 30/12/2026: motor 0.9.0 (regras 7): corridas à área, escanteio que vira gol, chute de longe, artilheiros menos exagerados, carrinho que desliza, menos vermelhos, favorito e divisões fracas mais perto do real.
- 30/12/2026: motor 0.8.0 (regras 6): escanteios, impedimentos e laterais mais perto do real, favorito vence mais; quem está na frente corta o passe, a bola vai mais colada ao pé e o drible sem necessidade caiu a um terço; o quadro diz quem tem a bola.
- 30/12/2026: motor 0.7.0 (regras 5): goleiro e finalizador pesam mais, menos pênaltis, gols contra na medida e estilos dos treinadores equilibrados.
- 29/12/2026: início e visão geral viraram painel do clube (posição, forma, condição, desfalques, caixa, tabela e notícias); jogos, competições, treino e contratos em cartões; times da partida no gramado, por setor; barra de atalhos no celular.
- 29/12/2026: visual novo da interface, a pedido do dono do projeto: campo com camisas na escalação, fichas no mercado, escudos e cores genéricos por clube, placar com escudos, tema noturno como padrão.
- 29/12/2026: tela de história do clube, com fundação, estádio, texto com fonte e ídolos; quem gere cargos chama e encerra ídolos como embaixador ou coordenador da base.
- 29/12/2026: contratos, copas, histórico e partidas do mundo ao vivo na interface; corrigidos os 15 defeitos da revisão independente.
- 29/12/2026: notícias e situação financeira na interface.
- 29/12/2026: tabelas no celular deixaram de partir nomes ao meio, avisam que há colunas ao lado e rolam pelo teclado.
- 29/12/2026: `scripts/play.sh` abre o jogo na máquina da pessoa.
- 29/12/2026: a API entrega o placar da disputa de pênaltis e uma escalação sugerida; o limite por pessoa passou de 60 para 120 pedidos seguidos (a reposição segue em 10 por segundo).
- 29/12/2026: mata-mata empatado é decidido na própria partida, com prorrogação onde o regulamento manda; acabou o jogo de desempate nas copas.
- 29/12/2026: Série A nas 38 datas publicadas pela CBF; jogo da liga ou da primeira fase do estadual é remarcado quando cai junto de copa ou torneio continental.
- 30/12/2026: sete copas nacionais da Europa (duas da Inglaterra, e Espanha, Itália, Alemanha, Portugal e Holanda) no mundo real, a partir dos confrontos já sorteados em 2026/27, com 26 clubes a mais (691); reabrem todo ano com as ligas. Falta a da França.
- 30/12/2026: seleções principais, com convocação de 26 e amistosos nas datas FIFA (migração 0056), e nomes em português para as repescagens de Alemanha, França e Portugal (0057). A API lista seleções, convocados, jogos e quem cada clube perde. Ainda sem tela, eliminatórias ou torneios.
- 30/12/2026: primeira divisão de Bélgica, Turquia, Escócia, Áustria, Suíça, Grécia, Dinamarca, Tchéquia, Polônia e Croácia no mundo real, com 110 clubes a mais (860), a partir dos placares reais de 2026/27; ligas de três e quatro turnos, grupos que continuam a tabela e disputa de vaga europeia (migração 0055). Sem queda, porque a segunda divisão desses países ainda não é jogada.
- 30/12/2026: Coupe de France e escala única de reputação dos clubes europeus, pelo coeficiente da Uefa (871 clubes). Primeira divisão de México, Noruega, Suécia e Coreia do Sul, as primeiras ligas fora da América do Sul com temporada no ano civil (930 clubes, 43 ligas), sem queda e com janelas estimadas.
- 30/12/2026: segunda divisão de dez países (Argentina, Uruguai, Chile, Colômbia, Equador, Peru, Paraguai, Noruega, Suécia e Coreia do Sul), com acesso, queda e, em três deles, mata-mata entre as divisões (1.349 clubes, 72 ligas).
- 30/12/2026: Major League Soccer nos dois formatos (1.174 clubes, 58 ligas): a temporada curta de 2027 e, a partir de julho, cinco divisões, 34 rodadas e mata-mata. Sem teto salarial nem jogadores designados, e a ordem dos classificados no mata-mata é suposição, porque a liga ainda não a publicou.
- 30/12/2026: mais quatorze ligas, já em andamento com os placares reais até 30/12/2026: Hungria, Ucrânia, Sérvia, Romênia, Japão, Arábia Saudita, Catar, Emirados, Austrália, Egito, Marrocos, África do Sul, Tunísia e Argélia (1.144 clubes, 57 ligas). Sem queda, sem copas e sem os torneios continentais de clubes de Ásia e África. O que difere da vida real está em `simplified`, por regulamento.
- 30/12/2026: Liga dos Campeões, Liga Europa e Liga Conferência em andamento no mundo real, com 324 placares conferidos, tabela única de 36 clubes sorteada por potes, repescagem e chave da Uefa, e 59 clubes de 32 países sem liga no jogo (750 clubes). Reabrem todo ano com vagas vindas das ligas e copas. Os clubes desses 32 países repetem a cada ano.
- 30/12/2026: as duas primeiras divisões de sete países da Europa no mundo real, com 272 clubes a mais (665), a partir dos placares reais de 2026/27; a temporada vira em junho, com acesso, queda e mata-mata entre divisões (migração 0054).
- 29/12/2026: mais sete estaduais de 2027 no mundo real (PA, MA, MS, RN, PB, ES e AL), com 37 clubes a mais.
- 29/12/2026: Recopa Sul-Americana no mundo real, nas datas de 2027; na simulação até abril, os jogos do Paulista e da Copa do Brasil do Palmeiras cederam o lugar.
- 29/12/2026: primeira divisão dos outros nove países da Conmebol, Libertadores e Sul-Americana no mundo real, com 158 clubes a mais e as vagas de cada ano.
- 29/12/2026: dez campeonatos estaduais de 2027 no mundo real, com 24 clubes a mais (migração 0052).
- 29/12/2026: Copa do Brasil e Supercopa reais no mundo, no lugar da copa nacional inventada.
- 29/12/2026: Séries A, B, C e D do Brasil no mundo real, com 174 clubes, calendário de 2027 e acesso e queda (migração 0051).
- 29/12/2026: atletas reais em 17 clubes da Série C e 8 da D, 361 com prova de maioridade (`real-lower-2027.json`).
- 29/12/2026: elencos de 2027 do Caxias e do Floresta, pelos anúncios dos clubes, e reforços do Guarani; 376 atletas reais em 26 clubes das Séries C e D.
- 29/12/2026: atletas de 2027 do Maranhão, Altos, América de Natal, Manaus e Ferroviário, pelos anúncios dos clubes, e do Marcílio Dias, pelo elenco no site; 466 atletas reais em 32 clubes das Séries C e D.
- 30/12/2026: elencos de 2027 lidos na imprensa regional para mais 14 clubes, e Botafogo-PB e Itabaiana refeitos; 587 atletas reais em 46 clubes das Séries C e D.
- 30/12/2026: elencos de 2027 de FC Cascavel, Novo Hamburgo, Porto Vitória, Atlético-PI e Piauí, e dois reforços do Altos; 631 atletas reais em 51 clubes das Séries C e D.
- 30/12/2026: elencos de 2027 de North, Campinense, Serra Branca, Manauara, Guarany de Bagé, São Luiz, Imperatriz, Brasil de Pelotas, Ceilândia e Potiguar de Mossoró, e reforços de outros clubes; 811 atletas reais em 61 clubes das Séries C e D.
- 30/12/2026: elencos de 2027 de Goiatuba, Agro, Tombense, Humaitá, Brasiliense e Santa Catarina, o do Anápolis completo e 67 datas de nascimento; 866 atletas reais em 67 clubes, com os 24 da Série C entre eles.
- 30/12/2026: elenco do Joinville retirado, porque era o de 2019; 839 atletas reais em 66 clubes das Séries C e D.
- 30/12/2026: elencos de Joinville (2026), Crac, Pouso Alegre, Tuna Luso, Cametá, Capital e Sobradinho; 886 atletas reais em 73 clubes das Séries C e D.
- 30/12/2026: elenco da URT e 23 datas de nascimento; 891 atletas reais em 74 clubes das Séries C e D.
- 30/12/2026: elencos gaúchos de 2027 (São José-RS novo, Ypiranga trocado, reforços de cinco clubes) e a Juazeirense, mais seis atletas que saíram das Séries A e B; 947 atletas reais em 76 clubes das Séries C e D.
- 30/12/2026: craque recusa clube bem menor, atleta pode se negar a renovar e clubes disputam quem está no fim do contrato (migração 0110).
- 29/12/2026: nova geração recalibrada para repor os craques.
- 29/12/2026: suspensão por cartões, limite de estrangeiros e banco por campeonato (migração 0050).
- 29/12/2026: o mundo calcula a moral de cada atleta antes do jogo e liga o árbitro de vídeo e o campo neutro conforme o regulamento.
- 29/12/2026: prazo de inscrição e limite de clubes por atleta em cada campeonato. A inscrição é automática; listas A e B e trocas por fase ainda não existem.
- 29/12/2026: mercado, cargos e lesões na interface (etapa 10).
- 29/12/2026: telas de gestão do clube (etapa 10) sobre as rotas do mundo.
- 29/12/2026: interface de gestão iniciada (etapa 10), ligada a contas, sessões e presença.
- 29/12/2026: tela de operação na interface: alertas, servidor, investigação de partida e registro de ações.
- 29/12/2026: mundo no servidor, segunda parte (migrações 0019 e 0040 a 0044): acordo de dívida e reputação, imprensa, limites contra conluio, mundo que anda sozinho com partidas ao vivo, contratos decididos pela pessoa e copa nacional.
- 29/12/2026: mundo no servidor (migrações 0006 a 0018): universo gerado, competições, relógio, evolução, lesões, economia, virada, mercado, cargos por convite e exportação de universo vivido.
- 29/12/2026: futebol no motor (regras 2): partidas inteiras com placar que nasce da bola cruzando a linha.
- 29/12/2026: transmissão da partida ao vivo e medida com espectadores.
- 29/12/2026: revisão independente das fases B a G e correção dos defeitos achados (ver SECURITY).
- 29/12/2026: fase F, medidor de equilíbrio.
- 29/12/2026: fase D, linha de base do laboratório de carga.
- 29/12/2026: fase C (replay com navegação e permissões, sem câmeras).
- 29/12/2026: fases E (longevidade) e G (operação e segurança, sem painel).
- 29/12/2026: fase B (continuidade das partidas) e servidor de partida com relógio real.
- 29/12/2026: etapas 03 e 04: integridade do banco, cópia, restauração e testes de queda.
- 29/12/2026: auditoria técnica e fase A (determinismo).
- 29/12/2026: integração contínua ativa; contas, sessões e presença implementadas no backend.
- 29/12/2026: contrato de API v1, catálogo de erros e servidor HTTP.
- 29/12/2026: ambiente analisado, arquitetura definida, núcleo, backend e banco iniciados, 12 documentos criados.
- 29/12/2026: o universo padrão passa a ter clubes e atletas reais (Séries A e B do Brasil de 2027), e a API devolve as cores de cada clube.
