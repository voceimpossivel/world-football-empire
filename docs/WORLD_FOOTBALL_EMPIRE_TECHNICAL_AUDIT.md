# Auditoria técnica e plano de consolidação

Feita em 29/12/2026 sobre o commit `0806de4`, lendo todo o código e executando toda a suíte (64 verificações do núcleo e 29 testes do backend, todos passando).

**Limite que condiciona o resto:** na data da auditoria não existia futebol no motor (passe, chute, gol, IA, colisão), nem cliente 3D, nem interface administrativa. Replay de gols, auditoria de IA, economia de 100 temporadas e capacidade real dependem disso.

**Depois da auditoria:** o futebol existe no motor desde as regras 2 (ver MATCH_ENGINE). Cliente 3D e interface administrativa continuam ausentes.

## Matriz

Estados: **pronto** (implementado e testado), **parcial**, **ausente**.

| Recurso | Estado atual | Lacuna | Risco | Próxima ação |
|---|---|---|---|---|
| **A. Determinismo por tick e sorteio** | pronto: 50 Hz, só `+ - * /` e raiz, SplitMix64, semente no banco | toda regra nova pode quebrar | alto | manter as travas e as referências em cada mudança |
| **A. Hash do estado** | era parcial: só movimento; táticas, trocas, configuração e recusas ficavam fora | **resolvido nesta entrega** | alto | ampliar a lista de estado junto com o futebol |
| **A. Estado canônico** | era ausente | **resolvido**: uma só lista gera hash, bytes e inspeção | médio | leitura de volta, na fase B |
| **A. Primeira divergência** | era ausente: só o hash final | **resolvido**: tick e campo exatos | alto | usar no servidor ao vivo |
| **A. Ambiente numérico** | era parcial: opções no CMake, que a Unreal não usa | **resolvido**: recusa ao compilar e ao executar | alto | módulo Unreal com `FPSemantics` preciso, etapa 11 |
| **A. Outras máquinas** | era parcial: Linux e Windows x64 | **resolvido**: também Linux ARM64 | médio | macOS e consoles só se virarem alvo |
| **A. Versão do motor e das regras** | era parcial: replay não conferia a versão e acusaria partida legítima após atualização | **resolvido** | alto | arquivar o executável a cada mudança de regra (`WFE_ENGINE_ARCHIVE`) |
| **B. Checkpoint** | era ausente | **resolvido**: gravar, recusar corrompido e continuar com o mesmo hash | alto | rever o intervalo com o motor completo |
| **B. Registro de comandos** | pronto: sequencial, imutável, gravado antes de simular | sem hash encadeado do próprio registro | médio | avaliar na fase G |
| **B. Rollback e recovery** | era parcial | **resolvido**: queda real testada; rollback auditado | alto | tela de operação, fase G |
| **B. Reconexão e ausência** | era parcial | **resolvido** no servidor: transmissão ao vivo que retoma do último lance, política e sinal de vida; "automático" só mantém as últimas ordens | médio | treinador de IA; cliente que use a transmissão |
| **C. Replay reconstruído** | era parcial | **resolvido**: qualquer trecho, com permissões, conferido contra o resultado oficial | médio | tela de replay |
| **C. Lances e câmeras** | parcial: cada evento já traz o trecho do lance | motor ainda sem gol, cartão ou lesão nesta versão; sem cliente 3D | médio | etapas 11 a 25 |
| **D. Laboratório de carga** | parcial: automatizado, com 1 a 4.000 partidas do núcleo sem IA; com futebol e mundo, 2.000 ao mesmo tempo nesta máquina | até 5.000 transmissões locais; sem rede real | médio | nova medida na máquina de produção |
| **D. Gravação da partida** | medida com o motor completo: os eventos de cada partida entram num lote só, cerca de 2 ms por partida | nenhuma conhecida | baixo | medir de novo na máquina de produção |
| **D. Tempo de um dia do mundo** | medido no mundo real de 1.349 clubes; mercado e motor mais rápidos | um dia de 208 jogos ainda leva 44 s em 4 núcleos, quase tudo motor | médio | medir na máquina de produção antes de aumentar o mundo |
| **E. Migrações do banco** | era parcial: conteúdo aplicado não era conferido | **resolvido**: soma por arquivo; banco mais novo que o código é recusado | médio | nunca editar migração aplicada |
| **E. Backups e exportação de universo** | era ausente | **resolvido** em teste: cópia, restauração, exportação e importação conferidas | alto | cópia a cada abertura e por dia no computador do jogo (`play.sh`), no mesmo disco; em servidor, ainda sem agendamento; volume de 100 temporadas medido com linhas inventadas, falta com temporadas reais |
| **E. Versão de dados e saves** | **resolvido**: versão por universo, passos automáticos e com aprovação | nenhum passo real existe ainda; o executável antigo do motor não é guardado | alto | primeiro passo real junto da primeira mudança de regra |
| **F. Auditoria de IA** | parcial: toda decisão com a bola explicada a partir da partida oficial, e esperado contra acontecido | sem a bola, goleiro e desarme; o treinador de IA guarda os motivos do plano, e reage ao placar; dirigentes de IA não existem; saída em texto, sem tela | médio | cada IA nova nasce com registro; ver MATCH_ENGINE |
| **F. Balanceamento** | parcial: medidor de equilíbrio por ano, com domínio de títulos, e comparação entre versões | 25 temporadas medidas com o motor real, três vezes, em universos pequenos (ver ECONOMY): craques, caixa parado e domínio de títulos corrigidos; mercado ainda pequeno; 50 temporadas de dinheiro e 100 de gerações medidas sem o motor real; faltam o universo padrão e décadas com o motor real | médio | medir várias temporadas do mundo real com `bench/seasons.ts --real` |
| **G. Autenticação e autorização** | parcial: sessão, cargos e limite testados | provedor real, HTTPS, limite para mais de um processo | alto | escolha do provedor pelo dono do projeto |
| **G. Integridade do resultado** | era parcial | **resolvido**: partida concluída travada; todo dia o servidor refaz partidas sorteadas e confere placar, dinheiro e contratos | alto | quem controla o banco inteiro ainda pode refazer tudo, o hash não é assinatura |
| **G. Auditoria administrativa** | parcial: contas, cargos, rollback e importação auditados; papel de operador, rotas e telas de investigação | rollback só por comando | baixo | decidir se vai para a tela |
| **G. Observabilidade** | parcial: métricas, prontidão, resumo operacional e alertas, também do mundo, em log, no banco e no painel; envio por webhook | nenhum destino escolhido; limiares provisórios | médio | definir quem recebe os alertas ao publicar |

## Medido com o mundo e o motor juntos (PRs 5 e 6)

**25 temporadas, motor real** (`docs/load/temporadas-25.json`): 3 universos de 2 países e 16 clubes, 8.451 partidas, motor em `59c56e3` e regras do mundo em `6e006b6`, antes das correções da revisão. Nenhum parou.

- **Dinheiro se acumula:** a receita anual quase não muda, e o caixa somado dos clubes sobe de 17% a 21% dessa receita para 93% a 124%. O crescimento perde força na segunda metade.
- **Os melhores atletas pioram:** o nível máximo cai de 91 a 96 para 83 a 86, e o corte dos 5% melhores, de 72 para 67 a 69. A média fica perto de 50. Novas gerações não repõem os craques iniciais.
- **Poucos campeões:** em cada primeira divisão, um clube ganhou de 12 a 20 dos 25 títulos. As divisões têm só 4 clubes, o que exagera o efeito.
- Mercado com 4 a 30 transferências por ano depois dos dois primeiros anos; insolvência só nos primeiros anos.
- É um universo pequeno: serve para achar tendência, não para prever o universo padrão de 168 clubes.
- **Repetido com o `main` de 29/12/2026** (`da18c51`), com as mesmas sementes e um quarto universo de divisões maiores: as três tendências continuam. Números e causas em ECONOMY.

**Uma rodada ao vivo no universo padrão** (`bench/soak.ts`)**:** 168 partidas no dia, 32 delas ao vivo em velocidade 8 para 60 clubes de pessoas, na mesma máquina de 4 núcleos. Servidor morto 4 minutos reais depois do apito: as 32 voltaram do último checkpoint, com cerca de 5 s de atraso, terminaram e viraram resultado oficial, e o dia fechou sozinho. Ordem gravada com p99 de 115 a 124 ms. Integridade: nenhum problema em 40 partidas refeitas e 1.642 transações.

**Atualização de um banco com dados,** do `main` até os quatro PRs: em etapas ou de uma vez, o esquema final é igual ao de um banco novo, as partidas antigas conferem o hash com o executável arquivado, e o universo exporta e importa. Partida em andamento precisa terminar antes de trocar as regras do motor.

## Tempo de um dia do mundo real

Medido em 30/12/2026 com `src/app/world/run.ts`, semente 7, 1.349 clubes e 35 mil atletas, motor de verdade (regras 7), 4 núcleos, janela de transferências aberta. Uma execução de cada.

| | Antes | Depois |
|---|---|---|
| Criar o mundo | 9,4 s | 9,9 s |
| Dia sem jogo (11/01) | 9,0 s | 3,0 s |
| Dia com 30 jogos (12/01) | 15,8 s | 8,7 s |
| Dia com 114 jogos (13/01) | 39,2 s | 27,5 s |
| Dia com 208 jogos (10/01) | 53,9 s | 44,3 s |

- **Mercado:** cada comprador sorteava a estimativa de todos os atletas do mundo, e o custo crescia com o quadrado do número de clubes. Agora os atletas ficam separados por posição, idade e nível, e cada clube só olha a faixa em que o erro máximo do observador ainda deixaria alguém interessar e caber no bolso.
- **Motor:** de 0,74 para 0,60 s de processador por partida. Quem está longe da bola é descartado antes das raízes e divisões.
- **Nada muda no resultado:** dois mundos andados por cinco dias saíram idênticos em negociações, contratos, elencos, saldos e placares; 390 partidas deram a mesma saída, hash incluído.
- Criar o mundo não mudou; a diferença é variação da máquina. Quase todo o tempo ali é gravar no banco.

## Dependências e incompatibilidades

- Produção: `jose`, `pg` e `zod`. Nada a acrescentar; esta entrega não adicionou nenhuma.
- **Unreal compila com matemática rápida por padrão** em Development, segundo [relato no fórum da Epic](https://forums.unrealengine.com/t/debug-game-development/2668723); a partir da 5.4 o módulo pode pedir precisão. Não verificado por nós. As travas novas recusam essa compilação.
- **ARM funde multiplicação e soma** com mais facilidade que x64. A trava detecta em execução.
- **Resolvido depois da auditoria:** as linhas marcadas "resolvido" descrevem entregas das fases A, B, C, E e G.
- **Hash novo não é comparável com o antigo.** Por isso existe `state_format`: partida antiga responde `wrong_engine`, sem acusação de fraude.

## Plano incremental

| Fase | Pode ser feito já | Espera o quê |
|---|---|---|
| A | entregue; ver TESTING | |
| B | entregue; ver MULTIPLAYER | cliente (28) |
| C | entregue; ver MULTIPLAYER | lances: futebol (15 a 25); câmeras: Unreal (11 a 14) |
| D | entregue como linha de base; ver ARCHITECTURE | números de capacidade: motor completo |
| E | entregue; ver DATABASE | temporadas de verdade: mundo simulado (09, 45) |
| F | decisões com a bola e medidor de equilíbrio entregues | IA de treinador e dirigentes; economia (39 a 45) |
| G | entregue no que não depende de tela; ver SECURITY e DEPLOYMENT | painel: interface administrativa (10) |

Ordem: C, D (linha de base), E, F e G, como pedido.
