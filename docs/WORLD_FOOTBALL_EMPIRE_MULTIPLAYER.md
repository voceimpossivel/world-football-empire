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

**Implementado e testado:** passos 2 a 7, com a partida processada em lote, e a rota HTTP do passo 1 com autenticação real de sessão e relógio substituído por versão de teste.
**Não implementado:** WebSocket, relógio ao vivo, presença por conexão. Etapas 28 a 30.

## Presença

O cliente avisa a cada 20 s; sem aviso por 60 s, aparece offline. Só quem administra o mesmo clube vê. Amigos entram na etapa 48.

## Por que o cliente competitivo não simula junto

O determinismo permitiria enviar só comandos, mas isso entregaria a tática secreta do rival a um cliente modificado. Em partida competitiva o cliente recebe snapshots com o que é visível. O replay completo só é liberado após o apito final.

## Transporte

Primeira versão: WebSocket seguro, um só protocolo para Unreal e web. TCP pode travar a fila em redes com perda; mediremos na etapa 30 antes de considerar UDP/QUIC.

## Reconexão e falhas

- Cliente cai: reconecta, recebe o snapshot atual e segue. A partida não pausa.
- Servidor de partida cai: outro processo reexecuta semente + comandos até o tick atual. O teste prova que entregar comandos ao vivo ou de uma vez produz o mesmo hash.
- Sem pausa unilateral em jogo competitivo. Regra para ausência prolongada: a definir na etapa 30.

## Espectadores

Atraso configurável; táticas ocultas nunca entram no fluxo do espectador.
Capacidade: **nenhum número é declarado** antes dos testes de carga.
