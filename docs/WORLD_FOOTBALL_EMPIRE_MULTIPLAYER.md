# Multiplayer

## Modelo

O jogador é treinador: envia poucas decisões, não movimentos por quadro. Logo, latência de 100 a 200 ms é tolerável e **não há predição no cliente**. O servidor simula; o cliente interpola.

## Caminho de um comando

1. O cliente envia `{clientKey, tipo, valores}` autenticado.
2. O backend confere o cargo no clube e trava a partida.
3. A mesma `clientKey` devolve o comando já gravado (proteção contra repetição).
4. O servidor atribui sequência por equipe e tick de recebimento. O cliente nunca informa o tick.
5. O comando vale no **próximo ponto seguro** após o recebimento (a cada 100 ms).
6. No ponto seguro, a ordem é (equipe, sequência) e só depois a simulação avança. Dois rivais simultâneos são aplicados juntos, sem vantagem por chegar primeiro.
7. Regras esportivas (limite de trocas, atleta já utilizado) são decididas pelo núcleo, que registra aceite ou motivo da recusa.

**Implementado e testado:** todos os passos por HTTP, com relógio real de 50 Hz no servidor.
**Não implementado:** WebSocket, envio de snapshots ao cliente, presença por conexão. Etapas 28 a 30.

## Presença

O cliente avisa a cada 20 s; sem aviso por 60 s, aparece offline. Só quem administra o mesmo clube vê. Amigos entram na etapa 48.

## Por que o cliente competitivo não simula junto

O determinismo permitiria enviar só comandos, mas isso entregaria a tática secreta do rival a um cliente modificado. Em partida competitiva o cliente recebe snapshots com o que é visível. O replay completo só é liberado após o apito final.

## Transporte

Primeira versão: WebSocket seguro, um só protocolo para Unreal e web. TCP pode travar a fila em redes com perda; mediremos na etapa 30 antes de considerar UDP/QUIC.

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
**Limite atual:** ainda não existe treinador de IA. "Automático" quer dizer que a equipe segue as últimas ordens.
Os prazos são escolhas iniciais, sem teste com pessoas.

### Rollback

É decisão de operação, nunca do treinador, e não tem rota pública. Volta ao checkpoint anterior ao tick pedido, exige motivo e autor, anula as ordens dadas depois dele (que continuam no registro) e entra na auditoria. "Acordo entre as partes" só vale em amistoso. Uma queda não usa rollback: a retomada não perde nada.

## Espectadores

Atraso configurável; táticas ocultas nunca entram no fluxo do espectador.
Capacidade: **nenhum número é declarado** antes dos testes de carga.

## Replay

O replay refaz a partida no motor; não há vídeo nem quadros guardados.

- **Navegação:** `GET /v1/matches/{id}/replay` traz equipes, eventos com o trecho sugerido de cada lance e as ordens do lado de quem pede. `GET /v1/matches/{id}/replay/{de}/{até}` traz até 30 segundos de quadros, 25 por segundo, no mesmo formato da partida ao vivo.
- **Quadros-chave:** na primeira visita a partida é refeita inteira, o hash oficial é conferido e um estado por minuto fica guardado. São descartáveis: 30 dias sem uso e são apagados; estragados, são refeitos.
- **Permissão:** partida de competição é pública depois do apito final. Amistoso é só de quem tem cargo em um dos dois clubes; para os demais ele não existe. Ordens e recusas só aparecem para o próprio lado.
- **Registro adulterado não vira replay.** Partida de motor antigo exige o executável antigo em `WFE_ENGINE_ARCHIVE`; sem ele, a resposta é `replay_unavailable`.
- **Duas vagas por processo** (provisório), para o replay não disputar processador com partidas ao vivo. Sem vaga: `replay_busy`, tentar de novo.
- **Quadro:** o formato está em `backend/src/modules/engine/frame.ts`. Seguir um jogador, comparar dois momentos e qualquer câmera usam só esses quadros: `node src/app/replay.ts` mostra os dois primeiros no terminal.

Medido com o núcleo atual, 90 minutos: 0,35 s na primeira visita, 12 a 17 ms por trecho de 30 s depois, 167 kB de quadros-chave por partida e 214 kB por trecho em base64. Vai mudar com o motor completo.

Falta: câmeras (cliente 3D). Os trechos de gol, cartão e lesão saem da mesma regra quando o motor produzir esses eventos.
