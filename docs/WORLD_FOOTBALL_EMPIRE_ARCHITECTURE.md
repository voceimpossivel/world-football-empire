# Arquitetura

## Ambiente verificado em 29/12/2026

| Item | Máquina de desenvolvimento na nuvem | Computador do projeto |
|---|---|---|
| Sistema | Linux x64, 4 núcleos, 15 GB de RAM, 61 GB livres | Windows x64 |
| Placa de vídeo | nenhuma | NVIDIA (há NVIDIA App); **modelo, memória e disco não verificados** |
| Unreal Engine | ausente | não aparece na lista de aplicativos |
| Visual Studio | ausente | não aparece na lista de aplicativos |
| Outros | g++ 13, clang 18, Node 22, Go, Rust, PostgreSQL 16, Redis | Blender 5.3, Git, Node, Python |

**Conclusão:** Unreal é viável no computador Windows, sujeito à verificação do hardware, e inviável na nuvem.
A Epic recomenda para a versão atual (5.9) Windows 11, 32 GB de RAM, 8 GB ou mais de memória de vídeo e Visual Studio 2026
([especificações](https://dev.epicgames.com/documentation/unreal-engine/hardware-and-software-specifications-for-unreal-engine)).
Núcleo esportivo, backend e banco não dependem disso e avançam na nuvem.

## Decisão principal: a simulação não mora dentro da Unreal

O futebol é uma biblioteca C++20 pura (`sim-core`). O servidor de partidas e o cliente Unreal ligam o mesmo código.

Motivos:
- **Autoridade barata.** Um servidor dedicado Unreal exige compilar a engine a partir do código-fonte
  ([documentação](https://dev.epicgames.com/documentation/unreal-engine/setting-up-dedicated-servers-in-unreal-engine))
  e carrega a engine em cada partida. O núcleo é um processo pequeno.
- **Um só motor.** Profissional, feminino e base mudam configuração, não código.
- **Mundo offline.** Milhares de partidas sem espectador precisam rodar sem renderizar.
- **Auditoria.** Semente + escalações + comandos reproduzem a partida bit a bit.

Custos aceitos:
- Não usamos Chaos nem a replicação da Unreal para o jogo; física e colisões são nossas.
- A animação segue a simulação. Se um pé não alcança a bola no desenho, corrige-se com IK e warping, ou devolve-se ao núcleo um limite físico melhor. O desenho nunca muda o resultado.

**Quando rever:** se até o fim da etapa 18 a animação guiada pela simulação não convencer visualmente, reavaliar mover a locomoção para dentro da Unreal.

## Componentes

```
Cliente Unreal (3D) ──snapshots 25 Hz / comandos── Servidor de partida (C++, sim-core)
        │                                                   │ resultado, eventos, hash
        └────────── HTTPS (com SSE) ──── Backend TypeScript ┘
Interface administrativa (React) ─ HTTPS ─┘        │
                                              PostgreSQL
```

- **Backend:** monólito modular em Node 22/TypeScript. Um processo, um banco, um schema por módulo.
- **Servidor de partida:** um processo por partida, sem acesso ao banco. Recebe configuração e comandos; devolve eventos e hash.
- **Cliente 3D:** hoje é o navegador (`web/src/match3d`, Three.js); a Unreal fica para depois, por decisão do dono do projeto em 29/12/2026. Desenha, toca som, envia comandos. Não calcula resultado.
- **Interface de gestão:** React, em `web/` (ver seção própria). As telas de gestão dentro do jogo ainda precisam de decisão (UMG ou navegador embutido), com protótipo na etapa 11.

Não adotados agora: Redis, filas externas, Go/Rust, Docker em produção, microsserviços. O outbox no PostgreSQL cobre os eventos. Cada um entra quando uma medição pedir.

## Módulos

`backend/src/modules/modules.json` é o contrato: os 23 módulos da especificação mais `world` (geografia, universo e relógio), `medical` (lesões) e `squad` (papel combinado, capitão e conversas). Nove ainda são só o contrato, sem código: `economy`, `staff`, `scouting`, `infrastructure`, `fans`, `history`, `notifications`, `moderation` e `admin`. As regras econômicas de hoje estão em `src/app/world`, porque combinam vários módulos.
Regras, todas verificadas por teste automático:

1. Dependências formam um grafo sem ciclos.
2. Um módulo só importa outro por `contract.ts`, e só se declarado.
3. Cada schema do banco tem um dono; chave estrangeira entre schemas exige dependência declarada.
4. Evento tem o prefixo do dono; só se escuta evento que alguém publica.

Reação (torcida, avisos) usa evento. A imprensa é exceção: é um gancho do fechamento do dia, porque eventos não viajam com um universo exportado. Chamada direta fica para quando a resposta é necessária na mesma transação.

## API e erros

- O contrato público é escrito em `backend/src/api/v1.ts` e publicado em `docs/api/v1/`, um arquivo por rota, para dois PRs só conflitarem se mudam a mesma. Um teste falha se os dois divergirem; `WFE_UPDATE_CONTRACT=1` regrava a pasta. Mudança incompatível cria a v2.
- Identificadores trafegam como texto, porque JSON perde precisão em inteiros grandes.
- Campo desconhecido é recusado. O cliente não informa tick nem usuário no corpo.
- `202` confirma o registro do comando; o aceite esportivo chega como evento da partida.
- Erros (`backend/src/platform/errors.ts`) seguem o RFC 9457 com `code` estável, `retry` e `requestId`. O cliente traduz pelo código. Erro fora do catálogo vira `internal`, sem detalhe na resposta e com registro no servidor.

## Interface de gestão (`web/`)

Fala só com a API v1, por HTTPS, na **mesma origem**: um proxy serve `dist/` e encaminha `/v1`. Por isso não há CORS. Regras de código em `web/README.md`.

- **Login:** a interface obtém um token do provedor, troca por uma sessão nossa e encerra a do provedor. Só `web/src/api/login.ts` conhece o Supabase.
- **Dependências:** React, a fonte Archivo (OFL, servida por nós) e, no desenvolvimento, Vite, TypeScript, Playwright e axe-core. Sem biblioteca de rotas, estado, tradução ou componentes: o uso atual cabe em poucas dezenas de linhas de cada.

- **Telas:** clubes do mundo, clube (visão geral, elenco, escalação, treino, jogos, competições, transferências, contratos, finanças, notícias), atleta, competição e partida. O menu mostra só o que o papel permite; quem decide é o servidor.
- **Atualização:** releitura a cada 60 s, porque o dia do mundo muda sozinho, e a cada 20 s para a presença. A escalação não relê sozinha: quem edita só descobre outra versão ao salvar, pelo `version_conflict`, e escolhe carregar a atual.
- **Partida ao vivo:** `web/src/app/live.ts` lê a transmissão com `fetch` e reconecta do último `id`, esperando até 5 s entre tentativas. O placar vem dos gols transmitidos. Quem tem `match.command` dá ordens e avisa que está presente a cada 10 s. As posições seguem fora do estado do React, em `match3d/feed.ts`, até o campo em 3D.
- **Campo em 3D:** `web/src/match3d`, baixado só quando alguém vai assistir (cerca de 160 KB comprimidos de código e 640 KB do jogador). Interpola os quadros de 25 por segundo que o servidor manda; não decide nada. Os gestos (chute, cabeceio, defesa, queda, comemoração) são escolhidos pelos lances e pela mudança de velocidade da bola, e servem só à imagem. No gol, a imagem para 2,6 s no último quadro antes da recolocação, porque o motor põe os times no lugar da saída no mesmo tick; a bola segue até a rede só na imagem, a transmissão corta para o autor e, na repetição, o gol passa de novo em câmera lenta por trás da rede (`goalshow.ts`). Ao vivo, guarda cerca de dez minutos de jogo para rever o último gol. Partida encerrada usa `getReplay` e `getReplayFrames`, em trechos de 30 s, só a pedido. Na repetição, a espera com a bola parada e sem lance é cortada (`skipTo` em `feed.ts`); ao vivo ela corre inteira, porque todos assistem juntos. Aparelho lento perde nitidez e sombra antes de perder fluidez: o nível cai pelos quadros atrasados, e não só pela média, e não volta ao que já pesou. Pele, cabelo e chuteira são genéricos, sorteados pelo código do atleta: o jogo não tem esses dados. O número da camisa é a posição do atleta na escalação, de 1 em diante, porque o jogo ainda não guarda a numeração real. A partida é de noite, com refletores, quando começa entre 18h e 6h no horário de quem assiste, e a pessoa pode trocar a luz. O som (torcida, apito, chute, trave) é gerado no aparelho por `sound.ts`, sem gravação, e começa desligado. Quem aparece pequeno na imagem usa uma malha com 60% menos triângulos (6 mil no lugar de 15 mil). Origem dos modelos em `web/public/match3d/CREDITS.md`. Céu, grama, concreto, asfalto, folhas e paredes de prédio usam fotos de domínio público e dois modelos de carro de licença livre (cerca de 630 KB, em `web/public/match3d`); luz, sombra, arquibancada e torcida são calculadas no aparelho. O campo aparece primeiro, e torcida e cidade entram depois, com a bola já rolando; em aparelho lento caem resolução, sombra e público, e por último a quantidade de desenhos por segundo. O relógio do campo segue os lances (acréscimos, prorrogação), e a disputa de pênaltis tem câmera própria, pausa em cada cobrança e placar das cobranças. O motor tira do campo no mesmo instante quem é trocado, expulso ou machucado; a caminhada até a lateral mais próxima (`leavers.ts`) é só imagem. A cena é desenhada em uma imagem intermediária e passa por `lens.ts` (sombra de contato, desfoque do fundo, brilho e cor); os níveis de qualidade em `viewer.ts` caem sozinhos quando os quadros demoram, sem nunca baixar de um ponto de imagem por ponto da tela.
- **Aviso de partida em andamento:** aparece em qualquer tela para quem tem `match.command`, por releitura dos jogos a cada 10 s, porque 30 s sem sinal de vida entregam o time à inteligência artificial. O título da aba também muda. Com a aba escondida, quem ligar nas preferências recebe um aviso do navegador, uma vez por partida; o navegador pode atrasar a leitura em até um minuto. Com o jogo fechado não há aviso: isso pede um serviço de envio.
- **Várias telas da mesma partida:** o servidor aceita três por pessoa. A que perde o lugar (`replaced`) para, esconde as ordens e só volta a pedido. Os controles de ordem seguem o que vale no motor até a pessoa mexer neles.
- **Operação:** `/operations` mostra alertas, servidor, falhas e filas, e relê a cada 30 s. A investigação de uma partida e o registro de ações só releem a pedido, porque cada leitura vai para a auditoria. O menu só a mostra a operadores; quem decide é o servidor.
- **Criar mundo:** em `/operations/worlds` o operador dá o nome, escolhe as ligas a mais e a duração de cada dia do mundo. O servidor grava o pedido na auditoria, responde 202 e cria o mundo real em outro processo, para não parar as partidas que ele simula (`app/universe/requests.ts`). É um mundo por vez em toda a instalação. Pedido e desfecho são linhas da auditoria com o mesmo alvo; sem desfecho em dez minutos, conta como falho. O mundo nasce oficial, com semente sorteada; particular ou competitivo, só por comando.
- **Números da partida** são contados na interface pelos eventos da súmula. Tipo de evento ou conta sem tradução aparece com o próprio código.

- **Mercado:** propostas recebidas, feitas e encerradas, busca de atletas e resposta. A interface nunca recebe o salário oferecido quando o clube é o vendedor, porque o servidor não o envia. O aviso de proposta à espera aparece no início e no clube. Universo fundado antes do mercado mostra que não tem mercado. A busca abre no que o caixa e a folha do clube sustentam, e cada ficha diz se o atleta viria e por qual salário (`interest`, `guideWageCentsMonth` e `fitsPayroll`, contas do servidor); a proposta já vem com esse salário.
- **Campeonato em destaque:** início e visão geral mostram o que está em andamento (`mainLeague` em `game.ts`): o estadual em fevereiro, a liga nacional quando ela começa. Sem nenhum em andamento, a liga nacional.
- **Painel do clube** (`pages/dashboard.tsx`): cada número é uma leitura da API que já existe; o que não chegou, ou o cargo não pode ver, não aparece. Na partida, os onze ficam por setor da vaga, não pela formação jogada: a API não diz qual foi, e `formation` em `getMatch` permitiria desenhá-la.
- **Menu do jogo:** `pages/home.tsx` é o menu principal: próximo jogo e uma porta para cada área, com uma leitura da API em cada uma. Quem tem um clube só vê no topo as camisas dos três atletas de linha que mais rendem na própria posição (`strongest`), sem goleiro nem lesionado; em tela estreita elas saem.
- **Dinheiro:** `i18n.money` mostra valores inteiros nas telas de leitura; limites, propostas e o que a pessoa precisa repetir usam `i18n.price`, exato.
- **Menu do jogo, primeiro acesso:** Quem não comanda clube vê os doze mais fortes ainda livres. No menu lateral as áreas ficam em grupos (`GROUPS` em `app/shell.tsx`).
- **Arte de fundo:** `web/src/art/` guarda imagens próprias, renderizadas por `web/art/stadium.py` e `web/art/pitch.py` (Blender) e acabadas por `web/art/finish.py`. Não há foto de terceiros nem marca real. O campo da escalação é uma dessas cenas, com as linhas nas medidas da regra; `pitch.py` imprime onde caem os cantos do campo, e `--near` e `--far` no `style.css` põem os cartões em perspectiva sobre ele. No alto contraste a cena dá lugar às linhas desenhadas.
- **Atletas em 3D fora da partida:** `web/src/match3d/studio.ts` desenha com o mesmo modelo da partida a camisa de costas, com o nome, nas listas (uma vez por atleta, guardada enquanto a página está aberta) e o atleta inteiro na página dele. Sem número na camisa, porque o jogo não guarda o número real. A página diz se a aparência veio de foto de uso livre ou é inventada. Com o 3D desligado nas preferências, com economia de dados, sem WebGL ou em aparelho lento, fica o desenho simples e nada é baixado.
- **Zonas da classificação:** título, vagas e rebaixamento são os que `getStandings` manda em cada fase; a tela só dá cor, legenda e nome para o leitor de tela (`ui/zones.tsx`).
- **Elenco no celular:** cada atleta vira uma ficha com condição, moral e atributos, e a ordem se escolhe numa lista. Os papéis de tabela ficam escritos no HTML.
- **Base** (`pages/academy.tsx`): os degraus do sub-17 ao profissional e, por atleta, o nível de hoje contra a média do profissional na mesma posição. O nível é a mesma conta das estimativas do servidor (`app/academy.ts`, comparada por teste). O que acontece na virada vem de `getSeasonPreview`. O coordenador da base só vê as mudanças entre equipes de base.
- **Ficha de desenvolvimento** (`pages/development.tsx`): na página do atleta da base ou com estimativa, para quem trabalha no clube: caminho, curva do nível com a faixa estimada em cada mês, o que mais mudou e as decisões possíveis.
- **Dia a dia** (`pages/daily.tsx`, regras de tela em `app/daily.ts`): uma equipe por vez, com quem pede atenção primeiro (risco de lesão, moral baixa, poucos minutos, adaptação de quem subiu). Tudo o que se decide sobre um atleta fica num diálogo só: conversa, treino próprio, papel e braçadeira. Risco, motivos da moral, prazos e reações vêm do servidor; a tela só ordena e escreve em palavras.
- **Gestão na página do atleta** (`pages/manage.tsx`): o mesmo diálogo do dia a dia, o contrato, a mudança de equipe, o empréstimo e a dispensa, no mesmo lugar.
- **Base, segunda leva** (`pages/tryouts.tsx`, `pages/investment.tsx`, `pages/loans.tsx`): peneiras, investimento e emprestados em abas. O sub-15 só aparece no clube que tem a equipe. A lotação de cada equipe vem de `getAcademy`; com o degrau seguinte cheio, o motivo entra no lugar do botão de subir.
- **Estatísticas** (`pages/stats.tsx`): na página do atleta, os totais do ano ficam separados das médias por jogo, porque finalizações, passes, desarmes e nota só existem nos jogos medidos, e a tela diz em quantos. O elenco tem a mesma leitura em tabela.
- **Centro de treinamento** (`pages/ground.tsx`): na aba de investimento da base. Número de campos sem fonte aparece como suposto.
- **Carreira real** (`pages/career.tsx`): o que o atleta fez antes do jogo, até o dia da leitura, com a fonte. Número que a fonte não traz aparece como "sem dado", nunca como zero, e nada se soma às estatísticas do jogo. Atleta inventado não tem esse quadro.
- **Até onde ele chega** (`pages/development.tsx`, `room` e `chance` em `app/academy.ts`): em palavras, só com a estimativa da comissão, que pode errar. O perfil de crescimento oculto não sai do servidor.
- **Comissão técnica** (`pages/crew.tsx`): no fim da tela de treino, as três funções, quem está nelas, o efeito e os candidatos do mês. Candidatos, salário e efeito são do servidor.
- **Contratos acabando:** a partir de meio ano antes da virada, o início e a visão geral avisam, com nomes, quem da equipe principal sai sem custo se ninguém renovar. A lista é a de `getSeasonPreview`, e só aparece a quem pode decidir contratos.
- **Escalação no celular:** o campo fica em pé. As linhas da formação dividem a largura por igual (`spotsOf`), porque as distâncias reais não cabem; com o texto muito ampliado, os onze viram cartões.
- **Time da comissão:** `getSuggestedLineup` traz titulares e reservas aptos para o próximo jogo; a tela os põe na formação do rascunho e nada vale até salvar. Sem nada salvo, a escalação já abre com esse time, que pode ser salvo sem mudanças; com o elenco curto, abre vazia. "Preencher vagas vazias" só completa o que falta, com o melhor de cada posição por atributos e descanso; onde falta alguém da posição entra quem joga mais perto dela, e no gol só goleiro, numa cópia dos pesos da comissão que um teste de unidade compara.
- **Pedido ao backend em aberto:** a ordem que cada `command_applied` cumpriu em `getMatch`.
- **Campeonatos:** o confronto ou o grupo de quem comanda vem primeiro e marcado. No mata-mata, as duas fases mais recentes ficam abertas e as antigas recolhidas, com a soma dos gols de ida e volta ao lado de cada clube.
- **Alcance do mercado:** a busca abre no país do clube e no que é do tamanho dele (`capsOf`: até 30% do caixa e 10% da folha, sem passar do espaço que resta nela). Outras opções: tudo o que cabe, ou qualquer valor. A ficha diz que parte do caixa e da folha o atleta leva.
- **Estádio em 3D:** a página do estádio monta com `match3d/arena.ts` as mesmas peças da partida (`layoutOf`, `stadium`, `town`), vazio, a partir da lotação e do formato de `getClubStadium`. A legenda diz se o formato tem fonte ou foi estimado, e que o entorno é inventado. Sem 3D (preferência, economia de dados ou aparelho sem WebGL) fica o desenho visto de cima.
- **Página da partida.** Quem marcou e quem foi expulso ficam embaixo do nome do time (`scorersOf` em `game.ts`): um autor por linha, com os minutos do mesmo relógio da súmula, e o gol contra leva o nome do atleta do outro time. Com largura, a súmula é uma linha do tempo, mandante à esquerda e visitante à direita; no celular, uma lista. O desenho de cada lance (`ui/lance.tsx`) é decorativo: o nome do lance está sempre escrito, e o do time continua no texto para leitor de tela. Lance sem autor na súmula não entra embaixo do placar.
- **Calendário dos jogos** (`Month` em `pages/fixtures.tsx`): o mês de relance acima da lista. A lista diz o mesmo por extenso e tem os endereços, por isso o desenho não vai para o leitor de tela. A semana começa no domingo em português e inglês, e na segunda em espanhol.
- **Condição:** a barra muda de cor com o cansaço (`ui/fresh.tsx`: abaixo de 75% âmbar, abaixo de 60% vermelha), e o número aparece sempre.
- **Notícias:** clube que ainda não virou notícia vê as do mundo, com o título dizendo isso. **Competições do clube:** cada campeonato mostra os últimos cinco resultados e o próximo jogo.
- **Moral:** a API manda de -1 a 1; a tela mostra cinco faixas com nome e um rosto (`ui/morale.tsx`). Na escalação, só aparece quem está fora do normal.
- **Campeonatos em andamento:** o líder só aparece em tabela única com jogo disputado e sem confronto decidido; grupos não têm um líder só. Dois destinos de fase na mesma tabela (oitavas e repescagem) têm cores diferentes. No celular, gols pró e contra saem da tabela e o saldo fica.
- **Campeonatos do mundo** (`pages/championships.tsx`, `/championships`): divisões, depois copas; os regionais ficam recolhidos. Cada campeonato tem três endereços: classificação, `/games` (rodada da vez, dita pelo servidor) e `/leaders`. Gol sem autor na súmula gera aviso, e jogo sem sofrer gol é da equipe, não do goleiro.
- **Seleções** (`pages/nations.tsx`, `/nations` e `/nation/ID`): a lista do universo, os convocados com o clube de hoje e os amistosos. Mundo criado antes das seleções mostra a lista vazia e diz por quê. No elenco e na escalação, um aviso nomeia quem foi chamado e em que dias; o botão de preencher não usa quem está fora no dia do próximo jogo. Quem recusa a escalação é o servidor. Ainda não dá para assistir a jogo de seleção.
- **Mercado** abre no que o clube pode pagar: `maxFeeCents` recebe o caixa e `maxWageCentsMonth` o que ainda cabe na folha, lidos em `getClubFinance`; "Qualquer" mostra todos. Quem não pode ver o caixa recebe a lista sem filtro.
- **Finanças:** contas sem movimento ficam em uma linha, com o nome de cada uma. Negociações em aberto só ocupam espaço quando existem.
- **Notícias:** o texto vem pronto do servidor no idioma pedido; a interface só escolhe entre clube e mundo e liga aos assuntos.
- **Cargos:** convite por apelido, aceite na tela inicial, retirada e saída. Convidar para proprietário pede confirmação, porque o aceite troca o dono do clube.

- **Relógio do mundo:** quando o universo tem ritmo, a visão do clube e a lista de universos mostram a duração do dia e o próximo fechamento, e a escalação mostra o prazo. A partida marcada aparece com a hora, sem placar, e a tela passa sozinha ao jogo. Dia, hora e velocidade vêm do servidor; o navegador só faz a conta do que falta.
- **Contratos:** salário, prazo e o que o atleta pede vêm do servidor, que também decide a recusa. Dispensar mostra a multa antes de confirmar.
- **Sair:** o aparelho esquece a sessão na hora e o servidor a encerra em seguida; se ele não confirmar, a pessoa é avisada. Rascunho de escalação fica preso à conta que o fez.

- **História e ídolos:** `web/src/pages/history.tsx` mostra `getClubAbout` a qualquer pessoa e, a quem trabalha no clube, os cargos de `getClubPosts`. O aviso de que o cargo é ficção aparece no painel e na confirmação. O texto da história só existe em português, e as outras línguas dizem isso.
- **Identidade dos clubes:** escudo e camisa são desenhos genéricos feitos a partir do nome do clube (`web/src/app/identity.ts`), iguais em qualquer aparelho. Clube com escudo em domínio público no Commons (`web/src/app/crests.json`) mostra o arquivo de `web/public/crests/`; a lista de fontes e o aviso de marca registrada ficam em Preferências. Nenhuma foto ou uniforme oficial é usado. As cores são as do campo `colours` do clube, quando a API o manda; sem ele, também saem do nome.
- **Camisa dos clubes:** clube com cores conhecidas nunca veste desenho sorteado. Os 47 clubes da lista `TRADITION` (`web/src/app/identity.ts`) usam o tipo tradicional (listras, faixas, diagonal, metades) com as próprias cores; os demais, camisa lisa. É só o tipo de desenho, sem marca nem detalhe de temporada, e cada clube tem a fonte em `docs/dados-reais/camisas.md`. `kitOf` dá a camisa fora de jogo e `kitsFor` as de uma partida, em que o visitante troca se confundir. A camisa plana, que aparece antes da 3D ou no lugar dela, tem o mesmo corte e o mesmo desenho.
- **Escalação e elenco no celular.** O campo vem logo após a formação; o aviso do time da comissão, as médias e os botões ficam abaixo dele, na mesma ordem para o teclado. Com troca por salvar e o time completo, o botão de salvar acompanha a tela, acima dos atalhos. No elenco, os onze atributos ficam recolhidos em cada ficha (`.more-row`); fechada, ela mostra o atributo pelo qual a lista está ordenada.
- **Contratos no celular.** Cada atleta é uma ficha baixa; renovar, emprestar, mudar de equipe e dispensar aparecem ao tocar na seta (`aria-expanded`). A lista começa no elenco principal, e a equipe de cada um só aparece quando o filtro mostra todas.
- **Sem repetir e sem rolar à toa.** No Início, a porta dos jogos conta o último resultado (o próximo jogo já está em cena) e a das notícias só a data (as manchetes vêm abaixo). Notícias do clube abrem com os últimos resultados do time principal. Obras do estádio e candidatos da comissão ficam recolhidos (`<details>`), e a condição física mostra os oito mais cansados até pedirem todos.
- **O que fazer agora.** No Início, depois do próximo jogo, uma lista com o que pede decisão (ofertas, pedidos, contratos, jogo e escalação, treino sem escolha, risco de lesão, moral, caixa), cada item a um toque (`pages/today.tsx`). O ciclo do jogo aparece no primeiro acesso de cada aparelho (`wfe.guide`) e volta por um botão.
- **Força na escalação.** Cada camisa do campo e do banco diz o nível (a média dos atributos, na escala da comissão), a condição e a moral fora do normal; quem joga fora de posição é marcado, mais forte quando nem é posição secundária.
- **Ficha no celular.** Nível geral junto dos pontos fortes; sem 3D a camisa fica acima do texto; a tabela de atributos abre a pedido, porque o desenho já mostra os números. Dizer "sem carreira" a um atleta real pede que o servidor diga se ele é real (getPlayer não diz hoje).
- **Escalação sem ruído.** Risco alto de lesão marcado na própria camisa; o rosto do ânimo aparece só em quem foge da maioria, dita numa frase; a barra de salvar fica baixa no celular. Na ficha, o nível fica ao lado do nome.
- **Elenco, proposta e próximos jogos:** no celular o elenco é uma linha curta por atleta (nível, condição, jogos e gols), por posição e do melhor para o pior. A proposta mostra o caixa e o que cabe na folha antes de digitar. A faixa de valor aceita pelo vendedor continua só na recusa do servidor: nenhuma rota a informa antes (pedido aberto à fundação). Com jogo em andamento, o Início leva à partida; os próximos jogos da visão geral são os do principal, com a base recolhida.
- **Resumo da temporada:** página do clube (`/club/{id}/summary`) e cartão no Início quando o servidor diz que a temporada acabou, tudo de `getSeasonSummary`. O que a rota não informa não aparece. "Quem saiu e quem chegou" separa o principal, a base (fechada) e os empréstimos; a nova geração do sub-15 não conta como chegada. Na primeira semana de janeiro o Início avisa quantos saíram e chegaram, com os mesmos números da página.
- **Campo da escalação:** cada vaga aparece onde o motor a põe em cada formação, com uma cópia de `kFormations` em `web/src/app/game.ts`; um teste de unidade falha se as duas divergirem. É um editor da escalação, não uma partida.

Os pedidos feitos ao backend até a manhã de 29/12/2026 foram atendidos e estão em uso. As duas cores principais de cada clube junto do nome, para clubes conhecidos, chegam com os dados reais.

## Quatro relógios

| Relógio | Quem controla | Passo |
|---|---|---|
| Gráfico | cliente | livre |
| Simulação | servidor de partida | 50 Hz fixos; decisões e comandos a cada 100 ms |
| Mundo | `src/app/world/clock.ts`, na hora marcada por `src/app/world/pacer.ts` | um dia do universo por vez |
| Calendário | módulo `calendar` | datas de jogos e janelas |

## Um dia do mundo

Um dia tem três fases, em `src/app/world/clock.ts`:

1. **Abrir** (`openDay`): cria as partidas com escalação. Vale a da pessoa; o que falta é completado. As partidas do time principal de clubes de pessoas ganham hora marcada.
2. **Jogar** (`playDay`): as demais são jogadas em paralelo, no motor real, e gravadas. As marcadas acontecem ao vivo (ver MULTIPLAYER).
3. **Fechar** (`closeDay`): entrega os resultados às competições e, em uma só transação, trata minutos, lesões, condição, evolução (domingo), estimativas, ligas encerradas, bilheteria, finanças (fim do mês), mercado, reputação e virada (31/12), imprensa e, por fim, o relógio.

`advanceDay` faz as três seguidas; é o que o comando `node src/app/world/run.ts` usa, sem partida ao vivo.

- **Cair no meio não muda a história.** Cada fase pode ser repetida. Um teste derruba o relógio mais de 200 vezes ao longo de um ano e o resultado é igual ao de um mundo sem quedas. Dois processos no mesmo dia avançam um dia só.
- **Todo sorteio vem de `world.universe.seed`**, por texto estável como semente, assunto e nome. Nunca de ids, da hora ou da ordem das linhas. A mesma semente dá a mesma história em outro banco.
- **O banco recusa** pular dia, voltar o relógio ou trocar a semente. Universo sem semente não avança.
- **Com ritmo definido, o servidor anda sozinho.** O ritmo de cada universo fica em `world.pace` e decide a hora, nunca o resultado: um teste compara a história com ritmo à do mundo por comando.
- **O mundo roda em processo separado** (`src/app/world/worker.ts`), iniciado e reiniciado por `src/app/main.ts`, com prioridade baixa: fechar um dia ocupa o processador e congelaria as partidas ao vivo.
- **Vários servidores podem dividir o banco:** uma trava por universo deixa um só cuidar dele. A falha de um universo não para os outros; ele tenta de novo com espera crescente, até 10 minutos.
- **O tempo perdido não é recuperado.** Depois de uma queda, o mundo segue no próximo horário, sem jogar vários dias em seguida.

## Imprensa

`src/app/world/press.ts` é o último gancho do fechamento: lê o que o dia gravou e escreve em `press.news`. A notícia nasce na transação do fato, então uma queda desfaz os dois.

- **Só fatos gravados:** títulos, vices de copa, acesso e queda, artilharia, goleadas, séries, zebra de copa, transferências, empréstimos, estreias de jovens, ausências e aposentadorias. O banco confere o fato antes de aceitar.
- **O texto não é guardado.** Ficam o modelo e os parâmetros; `src/modules/press/catalog.ts` monta a frase em português, inglês ou espanhol. Não há IA generativa.
- **Medido no universo padrão:** 888 notícias por ano e 72 ms por dia de rodada.
- Faltam entrevistas, rumores, torcida e efeito das notícias no jogo.

**Medido com o motor real:** um universo de 1 país e 10 clubes jogou 366 dias e 360 partidas, todas com placar, em 81 s na máquina de nuvem de 4 núcleos. Médias de 1,55 gol do mandante e 1,63 do visitante; mandante vence 40%, empate 21%. Ainda não há vantagem de mandante visível, e a amostra é pequena. O universo padrão ainda não teve um ano medido com o motor real.

**Um dia de rodada do universo padrão** (168 partidas), com o motor real e 4 núcleos divididos com outros trabalhos: abrir 0,65 s, jogar 79 s com 3 partidas por vez, fechar 1,15 s. O dia real precisa ser maior que isso.

## Limites técnicos medidos

Na máquina de nuvem, uma partida de 90 minutos com o futebol completo (regras 2) roda em 0,73 s em um núcleo com g++ e 0,60 s com clang (p99 por tick perto de 19 µs e 16 µs; orçamento do tick: 20.000 µs). Antes do futebol eram 0,42 s.
O hash passou a consumir palavras de 8 bytes de uma vez, em vez de byte a byte, o que baixou a partida de 1,04 s para 0,87 s na primeira versão do futebol.
Uma partida medida sozinha não é número de capacidade: rede, banco e concorrência ficam para o laboratório de carga.
Snapshot bruto: 214 bytes, 5,35 kB/s por espectador a 25 Hz, sem cabeçalhos nem compressão.

### O custo de um ano não pode crescer com a idade do universo
Simulando décadas, cada ano saía mais lento que o anterior. A busca por eventos pendentes relia todos os eventos do mesmo tipo desde o primeiro dia,
de todos os universos do servidor. Agora cada consumidor guarda até onde já recebeu tudo (`platform.event_cursor`, migração 0062). O atalho só anda sob uma
trava que garante não haver publicação em curso, para nunca passar por cima de um evento gravado com atraso; se alguém estiver publicando, fica para depois.

Medido em um mundo de 24 clubes, com o motor de mentira dos testes e três processos na mesma máquina de 4 núcleos, uma execução de cada:

| | Ano 1 | Ano 43, antes | Ano 43, depois |
|---|---|---|---|
| Um ano inteiro | 65 s | 90 s | 76 s |
| Uma busca sem nada pendente | | 52 ms | 1 ms |

O que ainda cresce são as leituras que passam por atletas aposentados e por todo o histórico financeiro. São pequenas aqui; medir de novo no universo padrão.

### Laboratório de carga: linha de base com o núcleo 0.3.0

`./scripts/load-lab.sh` sobe PostgreSQL próprio com gravação real em disco, 3 servidores de partida e partidas em tempo real. Aqui, uma ordem e um sinal de presença por partida a cada 5 s, medidos por 11 s em uma máquina virtual de 4 núcleos (Xeon 2,1 GHz) que também rodava o banco e o próprio laboratório. Dados completos em `docs/load/`.

| Partidas | Atraso do quadro (p50 / p99) | Ordem gravada (p50 / p99) | Núcleos: motor / Node / banco | Memória | Gravações por s |
|---|---|---|---|---|---|
| 1 | 82,5 / 186,1 ms | 5,2 / 5,2 ms | 0,001 / 0,009 / 0,001 | 112 MB | 2 |
| 10 | 80,4 / 102,9 ms | 4,5 / 6,7 ms | 0,006 / 0,051 / 0,011 | 214 MB | 16 |
| 100 | 88,1 / 151,8 ms | 4,4 / 7,7 ms | 0,056 / 0,173 / 0,092 | 271 MB | 125 |
| 500 | 99,4 / 181,3 ms | 3,2 / 7,6 ms | 0,21 / 0,299 / 0,361 | 485 MB | 574 |
| 1000 | 101,6 / 188,4 ms | 4,1 / 9,2 ms | 0,401 / 0,479 / 0,689 | 627 MB | 1182 |
| 2000 | 101,8 / 188 ms | 7,4 / 23,3 ms | 0,754 / 0,79 / 1,264 | 904 MB | 2383 |
| 4000 (abriram 2857) | 126,8 / 661,4 ms | 538,5 / 891,5 ms | 0,845 / 0,971 / 1,733 | 1356 MB | 3447 |

- **Isto não é capacidade do jogo.** O núcleo medido não tem IA, passe nem colisão. Repetir com o motor completo antes de dimensionar qualquer coisa.
- O atraso normal, perto de 100 ms, é o ritmo com que o servidor simula em blocos, não falta de processador.
- O primeiro gargalo hoje é o **banco**, não o motor: cada partida renova o horizonte a cada 2 s. Em 4.000 a máquina saturou, nem todas abriram e a ordem passou de 0,5 s. Se o motor completo não mudar isso, renovar várias partidas em uma só gravação é a primeira otimização a medir.
- Rodada de 100 partidas terminando juntas: todas com resultado oficial em 2 s entre a primeira e a última.
- Servidor morto com 37 partidas: todas assumidas pelos outros em 5,5 s, sendo 5 s o prazo de espera.
- **Não medido:** rede real, 5.000 e 10.000 partidas, disco e máquina de produção.

**Com o motor de futebol 0.4.0** (passe, gol, regras e IA dos jogadores; commit `9a56ab4`, ainda em calibração), na mesma máquina e no mesmo cenário:

| Partidas | Atraso do quadro (p50 / p99) | Ordem gravada (p50 / p99) | Núcleos: motor / Node / banco | Memória |
|---|---|---|---|---|
| 1 | 81,6 / 187,3 ms | 7,6 / 7,6 ms | 0,001 / 0,011 / 0,002 | 110 MB |
| 100 | 86,6 / 168 ms | 5,3 / 8,6 ms | 0,091 / 0,2 / 0,112 | 298 MB |
| 500 | 105,5 / 189,2 ms | 4,8 / 9,7 ms | 0,391 / 0,392 / 0,455 | 502 MB |
| 1500 | 102,7 / 190,3 ms | 11,1 / 39,4 ms | 1,046 / 0,743 / 1,282 | 834 MB |

Uma partida de 90 minutos custa 1,2 s de um núcleo (p99 por tick de 28 µs, para um orçamento de 20.000 µs). Em 1.500 partidas a máquina usou 3 dos 4 núcleos sem atrasar; o limite não foi procurado. Continua valendo: sem espectadores, sem rede real, repetir na máquina de produção.

**Motor recalibrado e mundo juntos** (`c6a1a1f`, `docs/load/motor-0.4.0-recalibrado.json`), janelas de 8 a 10 s nos primeiros minutos das partidas:

| Partidas | Atraso do quadro (p50 / p99) | Ordem gravada (p50 / p99) | Núcleos: motor / Node / banco | Memória |
|---|---|---|---|---|
| 1 | 81,1 / 83 ms | 7,4 / 7,4 ms | 0,001 / 0,018 / 0,002 | 129 MB |
| 10 | 75 / 102,9 ms | 5,8 / 9,2 ms | 0,009 / 0,061 / 0,015 | 278 MB |
| 100 | 78,8 / 151,5 ms | 4,3 / 9,9 ms | 0,077 / 0,18 / 0,097 | 399 MB |
| 500 | 94,7 / 169,1 ms | 4 / 7,9 ms | 0,339 / 0,344 / 0,427 | 566 MB |
| 1000 | 102,4 / 189,8 ms | 4,9 / 11 ms | 0,626 / 0,525 / 0,771 | 728 MB |
| 1500 | 101,5 / 187,4 ms | 6,9 / 18,5 ms | 0,91 / 0,705 / 1,155 | 900 MB |
| 2000 | 105,2 / 195,2 ms | 22,6 / 148,3 ms | 1,126 / 0,87 / 1,549 | 1083 MB |
| 3000 (abriram 2304 em 90 s) | 134,3 / 886,4 ms | 688 / 1033 ms | 1,009 / 0,872 / 1,781 | 1397 MB |

- **Esta máquina segura 2.000 partidas, já no limite:** a ordem fica mais lenta e sobra meio núcleo. Com 3.000 ela satura; por isso 5.000 e 10.000 não foram tentadas.
- O banco é o que mais consome, como no núcleo simples.
- Com espectadores: 1.000 em 100 partidas, 2.000 em 500 e 5.000 em 20, sem quadro faltando; o pior p99 de atraso foi 97 ms e cada transmissão usou 8,5 kB/s.
- 100 partidas que terminam juntas: todas oficiais em 2,1 s, com partidas de 10 s. Servidor morto com 34 partidas: todas retomadas em 5,5 s.
- **Não medido:** rede real, máquina de produção, partidas perto do fim e muitas trocas de tática por minuto.

**Com espectadores** (núcleo 0.3.0, sem futebol; `docs/load/espectadores-0.3.0.json`). Quem assiste roda na mesma máquina, por HTTP local. "Atraso" é quanto cada mensagem chegou depois do melhor momento daquela transmissão:

| Partidas × público | Transmissões | Atraso da mensagem (p50 / p99) | Ordem gravada (p99) | Núcleos do Node | Tráfego |
|---|---|---|---|---|---|
| 100 × 10 | 1000 | 30,5 / 68,7 ms | 7 ms | 0,248 | 66,7 Mbit/s |
| 20 × 250 | 5000 | 39,7 / 91,5 ms | 10,1 ms | 0,425 | 333 Mbit/s |

Nenhum quadro faltou e nenhuma transmissão caiu. Cada uma usa cerca de 8 kB/s, então **a rede contratada limita antes do processador**: 5.000 pessoas pedem 333 Mbit/s. O teto de 1.000 por processo continua até medir na máquina de produção.

## Decisões registradas

| Data | Decisão | Motivo | Alternativa recusada |
|---|---|---|---|
| 29/12/2026 | Hash cobre todo o estado esportivo; `state_format` 2 | partidas com limites de troca diferentes tinham o mesmo hash | manter o hash antigo ao lado: dois valores oficiais para sempre |
| 29/12/2026 | Guardar trilha de hashes, não estados | 4,3 kB por partida bastam para achar a janela; o resto se recalcula | gravar todos os snapshots |
| 29/12/2026 | Parar a partida se a CPU estiver em modo numérico errado | divergência silenciosa é pior que erro visível | só documentar as opções de compilação |
| 29/12/2026 | FNV-1a de 64 bits, com passo próprio por palavra desde o estado 3 | detecta divergência e é barato; quem altera o banco é tratado por permissões e auditoria | SHA-256 a cada 100 ms, sem ganho para divergência |
| 29/12/2026 | Ordem gravada antes de simular, com 100 ms de antecedência | queda nunca perde ordem confirmada; a simulação só espera se o banco demorar mais que isso | gravar em segundo plano |
| 29/12/2026 | Horizonte gravado antes de publicar | quem retoma não reescreve o que já foi visto | retomar do checkpoint e aceitar um pequeno salto |
| 29/12/2026 | Refazer a partida inteira antes de oficializar | o registro prova sozinho o resultado; custa simular duas vezes, a rever quando o motor ficar completo | confiar no processo ao vivo |
| 29/12/2026 | Conferir a soma das migrações aplicadas | editar uma migração antiga deixaria bancos diferentes com a mesma versão | confiar na revisão |
| 29/12/2026 | Exportação descobre as tabelas pelo catálogo do PostgreSQL e recusa o que não sabe classificar | tabela nova esquecida viraria perda silenciosa | lista escrita à mão |
| 29/12/2026 | Mudança de regra em universo existente só com aprovação | atualização do jogo não pode alterar um mundo sem aviso | aplicar tudo ao iniciar |
| 29/12/2026 | Métricas em texto do Prometheus, sem biblioteca | formato simples e aceito por qualquer coletor | dependência nova |
| 29/12/2026 | O fechamento do dia é uma transação só | cair no meio repete o dia inteiro, sem estado pela metade | não registrada |
| 29/12/2026 | O mundo anda em processo separado do servidor de partidas | fechar um dia congelaria as partidas ao vivo | mesmo processo |
| 29/12/2026 | Atraso do mundo não é recuperado | jogar vários dias em seguida tiraria da pessoa a chance de escalar | alcançar o calendário |
| 29/12/2026 | Reputação relativa ao país | o mundo não infla nem achata com os anos | somar pontos sem limite |
| 29/12/2026 | O mundo decide as lesões, não o motor | valem para jogo e treino, e o motor continua sem depender da história do atleta | não registrada |
| 29/12/2026 | Clube com pessoa nunca responde proposta sozinho | silêncio não é decisão | não registrada |
| 29/12/2026 | Login pelo Supabase Auth | compatível com OpenID Connect; o código continua sem depender dele | não registrada |

A situação de cada recurso está na [auditoria técnica](WORLD_FOOTBALL_EMPIRE_TECHNICAL_AUDIT.md).

Interface, decididas por Claude em 29/12/2026 e **à espera de revisão do dono do projeto**:

| Decisão | Motivo | Alternativa recusada |
|---|---|---|
| Interface e API na mesma origem | sem CORS e com política de conteúdo restrita | domínios separados |
| Token de sessão no armazenamento do navegador, só na aba por padrão | a API usa `Authorization`; a política de conteúdo bloqueia script de fora | cookie `HttpOnly`: resiste melhor a XSS, mas pede mudança no backend; reavaliar antes de abrir ao público |
| Partida em 3D no navegador (Three.js) antes da Unreal | decisão do dono do projeto em 29/12/2026: roda no PC e no celular sem instalar e pode ser testada na nuvem | Unreal já: visual melhor, mas depende do PC Windows e não pode ser testada aqui |
| Link de confirmação de e-mail não abre sessão sozinho | evita entrar sem perceber na conta de outra pessoa | entrar direto |

## Decisões em aberto

| Decisão | Prazo | Inclinação |
|---|---|---|
| Valor do ritmo oficial: minutos por dia, horários e velocidade. O mecanismo existe | antes de publicar | universos privados ajustáveis; oficial fixo |
| Formato binário do protocolo | etapa 28 | FlatBuffers ou Protobuf |
| Interface de gestão dentro da Unreal | etapa 11 | protótipo dos dois caminhos |
