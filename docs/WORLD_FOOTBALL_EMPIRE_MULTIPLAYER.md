# Multiplayer

## Modelo

O jogador é treinador: envia poucas decisões, não movimentos por quadro. Logo, latência de 100 a 200 ms é tolerável e **não há predição no cliente**. O servidor simula; o cliente interpola.

## Caminho de um comando

1. O cliente envia `{clientKey, tipo, valores}` autenticado.
2. O backend confere o cargo no clube e trava a partida.
3. A mesma `clientKey` devolve o comando já gravado (proteção contra repetição).
4. O servidor atribui sequência por equipe e tick de recebimento. O cliente nunca informa o tick.
5. O comando vale no **próximo ponto seguro** após o recebimento (a cada 100 ms de jogo).
6. No ponto seguro, a ordem é (equipe, sequência) e só depois a simulação avança. Dois rivais simultâneos são aplicados juntos, sem vantagem por chegar primeiro.
7. Regras esportivas (limite de trocas, atleta já utilizado) são decididas pelo núcleo, que registra aceite ou motivo da recusa.

**Implementado e testado:** todos os passos por HTTP, com relógio de 50 Hz no servidor.
**Escalação e ordens deixadas prontas** (`PUT /v1/teams/{teamId}/lineup`) valem desde o início da próxima partida da equipe. A gravação leva a versão lida: se outro administrador mudou antes, a resposta é `version_conflict`.

**Escalação sugerida** (`GET /v1/teams/{teamId}/lineup/suggested`) é a que o relógio usaria sem nada salvo, no 4-4-2 e com até 7 reservas: deixa de fora lesionados, suspensos, não inscritos e estrangeiros além do limite do próximo jogo. Só sugere: nada é gravado. Não chama atletas de outras equipes do clube; sem onze aptos, volta vazia.

**Disputa de pênaltis** aparece em `penalties`, separada de `score`, na agenda do clube, na chave e na partida. Nulo: não houve disputa.
**Não implementado:** presença por conexão; quem treina continua mandando o sinal de vida.

## Presença

O cliente avisa a cada 20 s; sem aviso por 60 s, aparece offline. Só quem administra o mesmo clube vê. Amigos entram na etapa 48.

## Vários administradores

Um clube pode ter proprietário, treinador, diretor esportivo, diretor financeiro e coordenador da base. Os cargos entram por convite aceito; o primeiro proprietário é quem assume um clube livre. Cada pessoa tem no máximo um clube por universo. O papel é conferido na mesma transação da gravação, então quem perde o cargo no meio não grava. Rotas em `/v1/clubs/{clubId}/members`, `/invites` e `/v1/me/invites`; regras em SECURITY.

## Por que o cliente competitivo não simula junto

O determinismo permitiria enviar só comandos, mas isso entregaria a tática secreta do rival a um cliente modificado. Em partida competitiva o cliente recebe snapshots com o que é visível. O replay completo só é liberado após o apito final.

## Transporte

Ordens vão por HTTP comum. A partida vem por `GET /v1/matches/{id}/live`, em Server-Sent Events: uma resposta HTTP que não termina.

**Por que não WebSocket, como estava previsto:** o fluxo só vai do servidor ao cliente, e as ordens já têm confirmação e proteção contra repetição por HTTP. WebSocket exigiria uma dependência nova no servidor e um segundo caminho para as ordens. A troca é reversível: o conteúdo das mensagens não depende do transporte. O navegador lê com `fetch`, porque `EventSource` não manda o cabeçalho de autorização. Falta conferir na Unreal.

| Mensagem | Conteúdo |
|---|---|
| `state` | ao entrar: equipes, campo, tick, quadro atual, quem comanda cada lado, as ordens em vigor do próprio lado e os lances até aqui |
| `play` | a cada 100 ms: 2 ou 3 quadros (25 por segundo de jogo; mais quadros em velocidade maior), os lances novos e, se mudaram, as ordens em vigor do próprio lado |
| `end` | `completed`: resultado oficial gravado; `void`: encerrada sem resultado; `replaced`: a mesma pessoa abriu outra transmissão além do limite, não reconectar sozinho |

- **Reconexão:** o cliente manda o último `id` em `Last-Event-ID` e recebe só os lances que faltam, mesmo que a partida tenha trocado de servidor. Depois de um rollback vem `reset: true`: descartar tudo e recomeçar. Conexão que cai sem `end`: tentar de novo após 1 s. Quem volta depois do apito recebe 409 `match_over`: buscar o replay, que tem os lances finais.
- **Nada mostrado é reescrito:** só sai o que já está dentro do horizonte gravado.
- **Quem não acompanha é desligado** com 256 kB de atraso, cerca de 25 s, e retoma do último id. Ninguém atrasa os outros.
- **Limites provisórios:** 3 transmissões por pessoa; a quarta toma o lugar da mais antiga. São 1.000 por processo, mais 100 só para quem tem cargo em um dos clubes. Sessão e cargo são conferidos de novo a cada minuto.

TCP pode travar a fila em redes com perda; medir na etapa 30 antes de considerar UDP/QUIC.

## Partida ao vivo e continuidade

`kickOff` marca a partida; qualquer processo com `LiveMatches` a assume. Cada partida tem um processo C++ próprio, sem acesso ao banco.

| Peça | Como funciona |
|---|---|
| **Registro de comandos** | a ordem é gravada no banco antes de ser simulada e confirmada. Ela recebe um tick 100 ms à frente, e a simulação não passa desse tick enquanto a gravação não termina |
| **Checkpoint** | estado exato a cada 10 s, com soma de verificação. Serve só para retomar rápido e é apagado no fim |
| **Horizonte** | o servidor grava até onde vai publicar *antes* de publicar. Quem retoma refaz até ali e só então aceita ordens. Por isso nada que um treinador viu é reescrito |
| **Dono e prazo** | um processo por partida, com prazo renovado. Sem renovação por 5 s, outro assume; o antigo não consegue mais gravar |
| **Resultado oficial** | no fim, a partida é refeita inteira a partir do registro e precisa dar o mesmo hash do que foi mostrado. Se não der, nada é gravado |

- **Servidor cai:** outro processo parte do último checkpoint válido; um corrompido é recusado e usa-se o anterior, até o início. O relógio da partida fica parado durante a queda, igual para os dois lados.
- **Reconexão:** `PUT /v1/matches/{id}/attendance` devolve o tick, quem comanda o lado, a última ordem registrada e o quadro atual. Reenviar uma ordem com a mesma `clientKey` não a duplica.

### Ausência

A partida nunca pausa, volta no tempo nem muda de resultado porque alguém saiu.

| | Competitiva | Amistosa |
|---|---|---|
| Lado passa ao automático após | 30 s sem sinal | 60 s sem sinal |
| Todos os treinadores ausentes | joga-se até o fim | encerrada sem resultado após 5 min |

É competitiva a partida que pertence a uma edição de campeonato. Qualquer ordem ou sinal devolve o comando na hora, e cada troca fica em `matches.control_change`.
Partida do calendário com hora marcada segue a regra competitiva mesmo se for amistoso: a história do mundo não depende de quem apareceu.
**Limite atual:** o treinador de IA só dirige clube sem dono, com ordens gravadas antes do apito. Em clube de pessoa, "automático" quer dizer que a equipe segue as últimas ordens.
Os prazos são escolhas iniciais, sem teste com pessoas.

### Rollback

É decisão de operação, nunca do treinador, e não tem rota pública. Volta ao checkpoint anterior ao tick pedido, exige motivo e autor, anula as ordens das pessoas dadas depois dele (que continuam no registro; as do treinador da IA valem, porque foram declaradas antes do apito) e entra na auditoria. "Acordo entre as partes" só vale em amistoso. Uma queda não usa rollback: a retomada não perde nada.

## Partidas ao vivo no calendário

O mundo e a partida ao vivo se encontram: todo jogo do time principal de um clube de pessoa tem hora marcada e é jogado ao vivo. Os da IA e os da base são jogados na hora, sem transmissão.

| Ajuste do universo (`src/app/world/pace.ts`) | Regra |
|---|---|
| Duração do dia | de 1 s a 7 dias reais, por universo; por minutos no comando |
| Prazo da escalação | fecha antes do primeiro horário; por padrão, 1 minuto antes. Depois dele, o que se salva vale para o dia seguinte |
| Horários | até 4 por dia. Com mais de um, os jogos se dividem, para um amigo ver o do outro |
| Velocidade | 1x, 2x, 4x ou 8x. 90 minutos levam de 90 a 11 minutos reais; o comando usa 8x se nada for dito |

- **Hora e velocidade não mudam** depois de marcadas (`matches.kickoff`).
- **O dia espera a partida, mas não para sempre.** Passados 10 minutos além da duração dela, o motor a conclui com as ordens já aceitas.
- **Queda no meio:** outro servidor retoma a partida e o placar chega ao mundo. Testado com duas pessoas simuladas.
- **Os prazos de ausência são em tempo real.** A 8x, 30 s sem sinal são 4 minutos de jogo: precisa de teste com pessoas.
- Ritmo, prazo e horários aparecem em `GET /v1/universes` e `GET /v1/clubs/{clubId}`. Pausar o universo segura a abertura e o fechamento; partida já marcada vai até o fim.
- **Não medido:** carga e tráfego acima de 1x, e uma partida do calendário entre pessoas reais.

## Mundos de pessoas: solo ou com amigos
Qualquer pessoa logada cria o próprio mundo em `/worlds` (`POST /v1/worlds`), pelo mesmo processo separado que cria os mundos do operador. O mundo é `kind = 'custom'` e tem uma linha em `permissions.private_world` (modo, anfitrião, limite de pessoas, convite) e uma por membro em `permissions.world_member`. Para quem não é membro nem tem cargo nele, toda rota responde como se o mundo não existisse.

- **Solo:** um membro só; o banco recusa o segundo, também por convite de cargo no clube.
- **Com amigos:** de 2 a 20 pessoas. O anfitrião cria um código de oito letras, um por vez, com sete dias de validade; o link é `/join/CÓDIGO`. Não há convite por e-mail. Quem abre o link sem estar logado volta ao convite depois de entrar.
- **Ritmo à mão (o padrão):** não há relógio. Cada dono de clube diz até onde deixa o mundo andar (`PUT …/ready`: um dia, ou até o próximo jogo), e o mundo anda até a data mais próxima entre todas. Membro sem clube não segura ninguém. No dia de jogo ele para antes; mandado jogar, a partida ao vivo começa 20 segundos depois. Dia que já abriu sempre termina, mesmo que alguém desista.
- **Ritmo com hora marcada:** de 30 a 1440 minutos por dia, como no mundo oficial, e o anfitrião pode pausar.
- **Saída:** o clube volta à inteligência artificial. Se sai o anfitrião, assume o membro mais antigo; se sai o último, o mundo fecha. Tirar alguém troca o código. Fechar não apaga os dados do banco.
- **Limites:** 2 mundos abertos por anfitrião, 5 pedidos em 7 dias e 10 mundos abertos por servidor (`WFE_MAX_WORLDS`). Os números são escolha nossa, não medida de capacidade.

- **Fechar e reabrir:** fechar tira o mundo da tela de todos e para o relógio; a tela pede a palavra FECHAR. Por 7 dias o anfitrião reabre, e cada pessoa volta com o mesmo cargo no mesmo clube, sem perder escalação, comissão, base ou conversas do mercado.
- **Relógio só com amigos:** mundo solo, ou de uma pessoa só, anda pelo botão. O relógio (um dia a cada N minutos) só pode ser escolhido pelo anfitrião quando há pelo menos duas pessoas; se sobrar uma, o mundo volta para o botão.
- **Quem some:** no ritmo à mão, o dia anda assim que todos os donos de clube ficam prontos; senão, o mundo espera até 30 minutos (o anfitrião escolhe de 5 minutos a 7 dias, e sempre há um limite), contados do primeiro que ficou pronto. Vencido o prazo, ele anda até onde os prontos pediram, e o clube continua da pessoa, com a última escalação salva ou a da comissão. Quem responde, mesmo para dizer que ainda não está pronto, ganha o prazo inteiro. Quem deixa o prazo vencer fica ausente: os avanços seguintes não esperam por essa pessoa, até ela responder, ou assumir um clube.

Os 30 minutos são escolha inicial, sem teste com pessoas.

## Espectadores

Vale a mesma permissão do replay: partida de competição é de qualquer pessoa com sessão; amistoso é só dos dois clubes. Aceite e recusa de ordem só chegam ao lado que mandou, e nem a contagem de lances revela que houve uma. Não há atraso proposital: o espectador vê o mesmo que os treinadores já veem.
Capacidade medida: ver ARCHITECTURE.

## Replay

O replay refaz a partida no motor; não há vídeo nem quadros guardados.

- **Navegação:** `GET /v1/matches/{id}/replay` traz equipes, eventos com o trecho sugerido de cada lance e as ordens do lado de quem pede. `GET /v1/matches/{id}/replay/{de}/{até}` traz até 30 segundos de quadros, 25 por segundo, no mesmo formato da partida ao vivo.
- **Quadros-chave:** na primeira visita a partida é refeita inteira, o hash oficial é conferido e um estado por minuto fica guardado. São descartáveis: 30 dias sem uso e são apagados; estragados, são refeitos.
- **Permissão:** partida de competição é pública depois do apito final. Amistoso é só de quem tem cargo em um dos dois clubes; para os demais ele não existe. Ordens e recusas só aparecem para o próprio lado.
- **Registro adulterado não vira replay.** Partida de motor antigo exige o executável antigo em `WFE_ENGINE_ARCHIVE`; sem ele, a resposta é `replay_unavailable`.
- **Duas vagas por processo** (provisório), para o replay não disputar processador com partidas ao vivo. Sem vaga: `replay_busy`, tentar de novo.
- **Quadro:** o formato está em `backend/src/modules/engine/frame.ts`. Seguir um jogador, comparar dois momentos e qualquer câmera usam só esses quadros: `node src/app/replay.ts` mostra os dois primeiros no terminal.

Medido com o núcleo atual, 90 minutos: 0,35 s na primeira visita, 12 a 17 ms por trecho de 30 s depois, 167 kB de quadros-chave por partida e 214 kB por trecho em base64. Vai mudar com o motor completo.

As câmeras ficam na partida em 3D do navegador. O motor não produz lesão, então não há trecho de lesão.
