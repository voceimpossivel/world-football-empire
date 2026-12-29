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
        └────────── HTTPS / WebSocket ── Backend TypeScript ┘
Interface administrativa (React) ─ HTTPS ─┘        │
                                              PostgreSQL
```

- **Backend:** monólito modular em Node 22/TypeScript. Um processo, um banco, um schema por módulo.
- **Servidor de partida:** um processo por partida, sem acesso ao banco. Recebe configuração e comandos; devolve eventos e hash.
- **Cliente 3D:** desenha, toca som, envia comandos. Não calcula resultado.
- **Interface de gestão:** React, em `web/` (ver seção própria). As telas de gestão dentro do jogo ainda precisam de decisão (UMG ou navegador embutido), com protótipo na etapa 11.

Não adotados agora: Redis, filas externas, Go/Rust, Docker em produção, microsserviços. O outbox no PostgreSQL cobre os eventos. Cada um entra quando uma medição pedir.

## Módulos

`backend/src/modules/modules.json` é o contrato: 23 módulos da especificação mais `world` (geografia, universo e relógio).
Regras, todas verificadas por teste automático:

1. Dependências formam um grafo sem ciclos.
2. Um módulo só importa outro por `contract.ts`, e só se declarado.
3. Cada schema do banco tem um dono; chave estrangeira entre schemas exige dependência declarada.
4. Evento tem o prefixo do dono; só se escuta evento que alguém publica.

Reação (imprensa, torcida, histórico) usa evento. Chamada direta fica para quando a resposta é necessária na mesma transação.

## API e erros

- O contrato público é escrito em `backend/src/api/v1.ts` e publicado em `docs/api/v1.json`. Um teste falha se os dois divergirem. Mudança incompatível cria a v2.
- Identificadores trafegam como texto, porque JSON perde precisão em inteiros grandes.
- Campo desconhecido é recusado. O cliente não informa tick nem usuário no corpo.
- `202` confirma o registro do comando; o aceite esportivo chega como evento da partida.
- Erros seguem o RFC 9457 com `code` estável, `retry` e `requestId`. O cliente traduz pelo código. Erro fora do catálogo vira `internal`, sem detalhe na resposta e com registro no servidor.

## Interface de gestão (`web/`)

Fala só com a API v1, por HTTPS, na **mesma origem**: um proxy serve `dist/` e encaminha `/v1`. Por isso não há CORS. Regras de código em `web/README.md`.

- **Login:** a interface obtém um token do provedor, troca por uma sessão nossa e encerra a do provedor. Só `web/src/api/login.ts` conhece o Supabase.
- **Dependências:** React, a fonte Archivo (OFL, servida por nós) e, no desenvolvimento, Vite, TypeScript, Playwright e axe-core. Sem biblioteca de rotas, estado, tradução ou componentes: o uso atual cabe em poucas dezenas de linhas de cada.

- **Telas:** clubes do mundo, clube (visão geral, elenco, escalação, treino, jogos, competições, finanças), atleta, competição e partida. O menu mostra só o que o papel permite; quem decide é o servidor.
- **Atualização:** releitura a cada 60 s, porque o dia do mundo muda sozinho, e a cada 20 s para a presença. A escalação não relê sozinha: quem edita só descobre outra versão ao salvar, pelo `version_conflict`, e escolhe carregar a atual.
- **Números da partida** são contados na interface pelos eventos da súmula. Tipo de evento ou conta sem tradução aparece com o próprio código.

Pedidos ao backend, sem os quais a tela funciona com limites:

| Pedido | Hoje |
|---|---|
| lista de países em `GET /v1/universes` | o filtro só conhece os países dos clubes já lidos |
| código em `transactions[].description` da rota de finanças | a descrição vem em português e não muda de idioma |
| filtro por equipe em `GET /v1/clubs/{clubId}/fixtures` | a interface filtra o mês já lido |
| rotas para dar e tirar cargos | nenhuma tela de equipe administrativa |

## Quatro relógios

| Relógio | Quem controla | Passo |
|---|---|---|
| Gráfico | cliente | livre |
| Simulação | servidor de partida | 50 Hz fixos; decisões e comandos a cada 100 ms |
| Mundo | módulo `world` | dia do universo |
| Calendário | módulo `calendar` | datas de jogos e janelas |

## Limites técnicos medidos

Na máquina de nuvem, uma partida de 90 minutos **do núcleo atual** roda em cerca de 0,42 s em um núcleo (p99 por tick perto de 3,6 µs; orçamento do tick: 20.000 µs).
Cobrir o estado inteiro no hash custou cerca de 28% sobre o núcleo anterior, medidos lado a lado (0,33 s para 0,42 s).
O núcleo ainda não tem IA nem colisões entre jogadores, então esse custo **vai subir** e não serve como número de capacidade.
Snapshot bruto: 214 bytes, 5,35 kB/s por espectador a 25 Hz, sem cabeçalhos nem compressão.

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
- **Não medido:** espectadores e rede real (não existe transmissão por WebSocket), IA, colisões, 5.000 e 10.000 partidas, disco e máquina de produção.

## Decisões registradas

| Data | Decisão | Motivo | Alternativa recusada |
|---|---|---|---|
| 29/12/2026 | Hash cobre todo o estado esportivo; `state_format` 2 | partidas com limites de troca diferentes tinham o mesmo hash | manter o hash antigo ao lado: dois valores oficiais para sempre |
| 29/12/2026 | Guardar trilha de hashes, não estados | 4,3 kB por partida bastam para achar a janela; o resto se recalcula | gravar todos os snapshots |
| 29/12/2026 | Parar a partida se a CPU estiver em modo numérico errado | divergência silenciosa é pior que erro visível | só documentar as opções de compilação |
| 29/12/2026 | FNV-1a de 64 bits | detecta divergência e é barato; quem altera o banco é tratado por permissões e auditoria | SHA-256 a cada 100 ms, sem ganho para divergência |
| 29/12/2026 | Ordem gravada antes de simular, com 100 ms de antecedência | queda nunca perde ordem confirmada; a simulação só espera se o banco demorar mais que isso | gravar em segundo plano |
| 29/12/2026 | Horizonte gravado antes de publicar | quem retoma não reescreve o que já foi visto | retomar do checkpoint e aceitar um pequeno salto |
| 29/12/2026 | Refazer a partida inteira antes de oficializar | o registro prova sozinho o resultado; custa simular duas vezes, a rever quando o motor ficar completo | confiar no processo ao vivo |
| 29/12/2026 | Conferir a soma das migrações aplicadas | editar uma migração antiga deixaria bancos diferentes com a mesma versão | confiar na revisão |
| 29/12/2026 | Exportação descobre as tabelas pelo catálogo do PostgreSQL e recusa o que não sabe classificar | tabela nova esquecida viraria perda silenciosa | lista escrita à mão |
| 29/12/2026 | Mudança de regra em universo existente só com aprovação | atualização do jogo não pode alterar um mundo sem aviso | aplicar tudo ao iniciar |
| 29/12/2026 | Métricas em texto do Prometheus, sem biblioteca | formato simples e aceito por qualquer coletor | dependência nova |

A situação de cada recurso está na [auditoria técnica](WORLD_FOOTBALL_EMPIRE_TECHNICAL_AUDIT.md).

Interface, decididas por Claude em 29/12/2026 e **à espera de revisão do dono do projeto**:

| Decisão | Motivo | Alternativa recusada |
|---|---|---|
| Interface e API na mesma origem | sem CORS e com política de conteúdo restrita | domínios separados |
| Token de sessão no armazenamento do navegador, só na aba por padrão | a API usa `Authorization`; a política de conteúdo bloqueia script de fora | cookie `HttpOnly`: resiste melhor a XSS, mas pede mudança no backend; reavaliar antes de abrir ao público |
| Link de confirmação de e-mail não abre sessão sozinho | evita entrar sem perceber na conta de outra pessoa | entrar direto |

## Decisões em aberto

| Decisão | Prazo | Inclinação |
|---|---|---|
| Ritmo do mundo compartilhado (quantos dias do universo por dia real) | etapa 09 | universos privados ajustáveis; oficial fixo |
| Provedor de autenticação | etapa 02 | qualquer um compatível com OpenID Connect; o código não depende da escolha |
| Formato binário do protocolo | etapa 28 | FlatBuffers ou Protobuf |
| Interface de gestão dentro da Unreal | etapa 11 | protótipo dos dois caminhos |
