# Segurança e integridade

## Ameaças e respostas

| Ameaça | Resposta | Estado |
|---|---|---|
| Cliente altera resultado ou atributos | cliente só envia comandos; servidor simula | implementado no núcleo e backend |
| Repetição de comando ou pagamento | chave de idempotência única no banco | testado |
| Comandar o clube de outro | cargo conferido na mesma transação | testado |
| Trocar dados da partida depois | registros imutáveis; o replay confere hash, trilha e súmula e aponta a janela alterada | testado |
| Ver a tática do rival | snapshots só com o visível | planejado, etapa 28 |
| Injeção SQL | consultas parametrizadas | adotado |
| Token de login forjado, vencido ou repetido | assinatura assimétrica, emissor, público, idade máxima de 10 min, uso único pelo conteúdo assinado | testado |
| Alterar partida encerrada | gatilhos no banco, também contra `TRUNCATE` | testado |
| Vazamento do banco | só o SHA-256 do token de sessão é guardado | testado |
| Script de terceiros na interface | política de conteúdo só aceita script próprio; nenhum HTML montado com dados | adotado; os testes falham se houver violação |
| Excesso de tentativas | limite por endereço no login e em sessões inválidas, por usuário nas demais rotas; IPv6 conta pelo bloco /64 | testado, só para um processo |
| Conexão lenta de propósito | 5 s para os cabeçalhos, 10 s para o pedido inteiro | testado |
| Mandar ordens depois de perder o cargo | cargo conferido a cada ordem e a cada sinal de presença | testado |
| Estranho segurando a simulação com ordens | cargo conferido antes de reservar o tick | testado |
| Mudança de cargo escondida | gatilho no banco grava toda mudança em `platform.audit` | testado |
| Dar a si ou a outro um cargo maior | o banco só aceita cargo com permissões que quem convida já tem | testado |
| Dar cargo a quem não quer, ou ficar com dois clubes | convite com aceite; um clube por pessoa em cada universo, também em pedidos simultâneos | testado |
| Listar as contas do jogo pela busca | só quem administra cargos busca; até 5 resultados por prefixo, só número e apelido, com limite próprio de pedidos | testado |
| Ver o que o clube não deveria saber | perfil de crescimento e data real de volta de lesão não saem do servidor; negociação esconde o nível exato de um lado e o salário do outro | testado |
| Combinar preço para passar dinheiro ou craque a um amigo | faixa de preço entre clubes de pessoas, conferida na proposta, na contraproposta e no aceite; máximo também ao comprar da IA, que um amigo poderia assumir depois | testado; uma conta nos dois lados ainda é defeito conhecido |
| Dispensar para o amigo contratar de graça | multa paga na hora; o dispensado só volta ao mercado na virada | testado, também no banco |
| Contratar sem poder pagar | teto de folha para pessoas; clube em acordo de dívida não compra nem contrata | testado |
| Descobrir pela imprensa uma lesão, um valor ou um aperto do rival | a notícia de ausência sai só das escalações, que são públicas, igual para lesionado e preterido, e não dá motivo; menores de 18 ficam fora; valor de transferência e aperto financeiro nunca viram notícia | testado |
| Descobrir o nível de um atleta pelos erros | os limites de preço e o salário pedido por um livre usam a visão de um observador neutro, não o nível real | implementado |
| Conta falsa, conluio, automação | faixa de preço, teto de salário, carência e limite de negócios por par; falta análise de comportamento com revisão humana | etapas 46 e 59 |
| Roubo de conta | lista de aparelhos e revogação testadas; MFA fica no provedor | parcial |

## Contas e sessões

O provedor confirma quem é a pessoa; nós trocamos o token dele por uma sessão própria, aleatória, que pode ser encerrada na hora. A sessão vence após 30 dias sem uso ou 180 dias no total. Não guardamos senha nem e-mail.

**Não exponha à internet ainda:** faltam HTTPS, provedor real e revisão de segurança. `WFE_TRUST_PROXY=1` só pode ser ligado atrás de um proxy próprio.

## Mudança de cargo

Toda inclusão, troca ou retirada em `permissions.club_role` e `permissions.role_permission` entra na auditoria, inclusive a feita à mão no banco. As rotas informam o autor na mesma transação; numa mudança feita à mão, só o usuário do banco fica registrado. Quem é superusuário do banco ainda consegue desligar gatilhos: contra isso só servem permissões separadas no banco e cópia da auditoria em outro lugar, que não existem.

**Convites:** valem 7 dias, até 20 pendentes por clube, e exigem que número e apelido sejam da mesma conta. Convidar alguém para proprietário é transferir o clube: ao aceitar, um sai e o outro entra. Largar o clube ou apagar a conta encerra cargos e convites, e o clube volta para a IA.

**Permissões:** cada papel tem uma lista em `permissions.role_permission`, conferida na mesma transação da gravação. A tabela em linguagem comum está em GAME_DESIGN. A migração 0043 acrescentou `contracts.manage` e `squad.move` (proprietário e diretor esportivo) e `squad.move_youth` (coordenador, só entre equipes de base). A origem de cada parte da reputação só aparece para quem tem `finance.view`.

**Ritmo do mundo:** só por comando na máquina do servidor, com registro na auditoria. A API apenas mostra.

**Operador do jogo:** papel separado dos cargos de clube, em `permissions.operator`. Vê o resumo, os alertas, a auditoria recente e a investigação de qualquer partida, com as ordens dos dois lados e quem mandou cada uma. Não muda nada: rollback e passos de universo continuam só por comando no servidor. Conceder ou retirar é por `node src/app/operator.ts grant <id ou apelido> "<motivo>"` na máquina do servidor, porque a API não sabe criar operadores. Conceder, retirar e consultar uma partida ou a auditoria deixam rastro. A lista de auditoria é paginada e omite as consultas a ela mesma, que continuam gravadas. No comando, só dígitos é sempre número de conta, nunca apelido. Quem tem cargo em um dos dois clubes não abre a investigação enquanto a partida está em andamento.

## Mundos de pessoas
- O código do convite só aparece para o anfitrião, não vai para a auditoria e tem cerca de 40 bits; tentativas passam pelo mesmo limite de pedidos da busca de pessoas.
- Código vencido, trocado, de mundo fechado ou inventado dá a mesma resposta, `world_invite_not_found`.
- O limite de pessoas é conferido no banco, com o mundo travado: numa corrida pela última vaga, uma pessoa entra.
- Configurar, convidar, tirar e fechar são só do anfitrião; entrar, sair e mudar ficam na auditoria.

## Operação

| Comando, em `backend/` | Para quê |
|---|---|
| `node src/app/ops.ts [--json] [--days=7]` | partidas ao vivo e seu servidor, falhas, eventos pendentes, ordens recusadas, rollbacks, ausências por clube, universos com ritmo e seu atraso |
| `node src/app/integrity.ts [--json] [--sample=20]` | procura adulteração; sai com 1 se achar e 2 se não puder conferir |
| `node src/app/alerts.ts` | uma linha JSON por alerta ativo; sai com 1 se houver algum |

- **Métricas:** com `WFE_METRICS_PORT`, o servidor atende `/metrics`, `/healthz` e `/readyz` em `127.0.0.1` (ou `WFE_METRICS_HOST`). Não há senha: nunca publique essa porta. Sem a variável, fica desligado. Nenhum rótulo leva usuário, partida ou token.
- **`WFE_SERVER_NAME`** identifica o servidor nos registros de falha; sem ela, vale o nome da máquina.
- **Alertas:** o processo principal avalia as regras a cada minuto e escreve no log quando um alerta surge e quando passa. Com vários processos, cada um escreve o seu log, mas em `platform.alert` cada assunto em aberto é uma linha só. Os limiares, em `src/app/alerts.ts`, são **provisórios**.
- **Envio dos alertas:** com `WFE_ALERT_WEBHOOK`, o servidor manda um POST em JSON quando um alerta surge e quando passa, no formato que Slack e Discord aceitam (`text`, `content`) e com a lista em `alerts`. Só HTTPS. Sem resposta 2xx, tenta de novo a cada minuto: pode chegar repetido, não some. O endereço é um segredo e não aparece nos erros. **Sem a variável, ninguém é avisado**, e hoje nenhum destino foi escolhido. Nunca testado contra Slack ou Discord de verdade.
- **Conferência automática:** o servidor roda o mesmo que `integrity.ts` uma vez por dia, um servidor por vez, e grava em `platform.integrity_run`. Problema vira o alerta crítico `integrity_problem`; não conseguir conferir vira `integrity_failing`, com nova tentativa em uma hora; três dias sem terminar, `integrity_late`. O painel do operador mostra a última.
- **Ausência não é prova de abuso.** O resumo aponta clubes para investigar; internet ruim produz os mesmos números.
- **Placar:** a conferência compara também o placar gravado, o dos 90 minutos e o dos pênaltis com os da partida refeita. Antes, trocar só essas colunas passava despercebido, porque o hash é do estado do jogo.
- **Limites da conferência:** o replay é por amostra, e partida de outra versão do motor aparece como não julgada. Quem alterar partida, registro, evento e trilha de forma coerente não é detectado, porque o hash não é assinatura.

## Defeitos achados e corrigidos em 29/12/2026

Duas revisões independentes; cada correção tem teste. Migração 0045.

- **Virada que parava** em sementes raras por falta de goleiro: o plano agora cria atleta de base em último caso. 8 sementes por 25 anos rodaram sem parar.
- **Uma conta nos dois lados** de uma negociação: largar o clube cancela as conversas dele, cada passo guarda quem falou, e há carência de 7 dias do mundo para assumir outro clube. Cada par de clubes de pessoas fecha no máximo 3 negócios por janela.
- **Salário** tem teto absoluto (15 vezes o percentil 90 do profissional), e um contrato não distorce mais a régua de preços.
- **Pedidos pesados** conferem antes de travar, esperam no máximo 1,5 s e têm limite por processo e por pessoa. Com 12 pedidos e o universo travado, uma leitura simples caiu de 4,1 s para 6 a 10 ms.
- **Universo particular** responde a estranhos como se não existisse.

## Pendências conhecidas

- Uma segunda conta da mesma pessoa contorna a carência e a regra dos dois lados; detectar isso é da etapa 59.
- Os limites de uso são por processo e somem ao reiniciar.
- Um evento que sempre falhe trava a fila do seu consumidor, só no universo dele; os outros universos seguem. Há alerta, mas não há desvio automático.
- O usuário do banco é um só, com todos os poderes.

## LGPD

Coletar o mínimo: identificador, apelido, idioma e nome do aparelho; o e-mail fica no provedor. Registros de auditoria guardam o número do usuário, não o nome, para permitir exclusão sem destruir o histórico do mundo. Exportação e exclusão estão implementadas. A exclusão remove apelido, vínculo, sessões, cargos, convites e presença; o número da conta permanece no histórico. Cópias de segurança e a conta no provedor precisam de política própria. Se houver público menor de idade, é preciso avaliação jurídica antes do lançamento.

## Segredos

Nunca no repositório. Desenvolvimento usa variáveis de ambiente.

## Revisão independente (29/12/2026)

Dois revisores leram e atacaram o código das fases B a G. Em 8 rodadas de quedas e trocas de servidor provocadas, com cerca de 24 mil quadros e 10 mil ordens confirmadas, nenhuma ordem se perdeu e nenhum quadro foi contradito. Os defeitos achados em volta disso foram corrigidos, cada um com teste em `resilience.test.ts`:

- conexão da simulação com o banco que morre em silêncio agora vence em 4 s e a partida é retomada (na API, a consulta vence em 35 s); com muitas conexões mortas pode levar algumas dezenas de segundos;
- máximo de 600 ordens por lado em cada partida, e poucas no banco ao mesmo tempo; a simulação usa conexões separadas das da API;
- partida quebrada não ocupa a vaga das outras, e a espera entre tentativas recomeça depois de 30 s sem falha;
- limites de pedidos cobrados antes da consulta, sem expulsar quem já entrou do mesmo endereço;
- token de login não vale de novo depois de apagar a conta;
- `/readyz` só responde pronto com a API atendendo, e uma conexão muda não segura a parada do servidor;
- motor morto pelo sistema não é mais chamado de adulteração, e falhas antigas não escondem as atuais nos alertas.

**Fica como limite:** a importação de universo confere a elegibilidade com os dados atuais do atleta; se alguém corrigir uma data de nascimento direto no banco, a exportação funciona e a importação pode ser recusada. Se as regras do motor mudarem com partidas em andamento, elas não continuam: espere terminarem.

**Transmissão e operador (revisão separada, no mesmo dia).** Um revisor achou 10 defeitos, corrigidos assim:

| Defeito | Correção |
|---|---|
| quem caía durante a autenticação ocupava a vaga até o fim da partida; bastava isso para esgotar o servidor | a conexão é conferida de novo ao abrir |
| um apelido só de números impedia a revogação de um operador, ou recebia o papel de outra conta | só dígitos é sempre número de conta |
| a plateia usava as conexões de banco da simulação | usa as da API |
| recarregar a auditoria empurrava as ações para fora da lista | lista paginada, sem as consultas a ela mesma |
| cliente mudo segurava a conexão depois do fim | cortado após 10 s |
| após um rollback, um operador que treina deduzia quantas ordens o rival deu | número oculto com a partida em andamento |
| partida começada antes da migração `0024` perdia os lances antigos para quem assiste | refeita do início |
| rollback e checkpoint podiam travar um ao outro | mesma ordem de travas |
| banco instável podia adiar a saída de quem perdeu o acesso | cada conferência vale sozinha |
| conexões velhas ou plateia barravam o próprio treinador | a nova substitui a antiga, e há vagas reservadas |

Cada um tem teste. Não verificado: rede real com perda, proxy, cliente Unreal e mistura de versões do servidor.
