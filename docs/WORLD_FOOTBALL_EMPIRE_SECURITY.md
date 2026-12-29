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
| Conta falsa, conluio, automação | análise de comportamento com revisão humana | etapas 46 e 59 |
| Roubo de conta | lista de aparelhos e revogação testadas; MFA fica no provedor | parcial |

## Contas e sessões

O provedor confirma quem é a pessoa; nós trocamos o token dele por uma sessão própria, aleatória, que pode ser encerrada na hora. A sessão vence após 30 dias sem uso ou 180 dias no total. Não guardamos senha nem e-mail.

**Não exponha à internet ainda:** faltam HTTPS, provedor real e revisão de segurança. `WFE_TRUST_PROXY=1` só pode ser ligado atrás de um proxy próprio.

## Mudança de cargo

Toda inclusão, troca ou retirada em `permissions.club_role` e `permissions.role_permission` entra na auditoria, inclusive a feita à mão no banco. Quem escrever a tela de cargos deve informar o autor na mesma transação com `set_config('wfe.actor_user_id', id, true)`; sem isso, só o usuário do banco fica registrado. Quem é superusuário do banco ainda consegue desligar gatilhos: contra isso só servem permissões separadas no banco e cópia da auditoria em outro lugar, que não existem.

**Operador do jogo:** papel separado dos cargos de clube, em `permissions.operator`. Vê o resumo, os alertas, a auditoria recente e a investigação de qualquer partida, com as ordens dos dois lados e quem mandou cada uma. Não muda nada: rollback e passos de universo continuam só por comando no servidor. Conceder ou retirar é por `node src/app/operator.ts grant <id ou apelido> "<motivo>"` na máquina do servidor, porque a API não sabe criar operadores. Conceder, retirar e consultar uma partida ou a auditoria deixam rastro. A lista de auditoria é paginada e omite as consultas a ela mesma, que continuam gravadas. No comando, só dígitos é sempre número de conta, nunca apelido. Quem tem cargo em um dos dois clubes não abre a investigação enquanto a partida está em andamento.

## Operação

| Comando, em `backend/` | Para quê |
|---|---|
| `node src/app/ops.ts [--json] [--days=7]` | partidas ao vivo e seu servidor, falhas, eventos pendentes, ordens recusadas, rollbacks, ausências por clube |
| `node src/app/integrity.ts [--json] [--sample=20]` | procura adulteração; sai com 1 se achar e 2 se não puder conferir |
| `node src/app/alerts.ts` | uma linha JSON por alerta ativo; sai com 1 se houver algum |

- **Métricas:** com `WFE_METRICS_PORT`, o servidor atende `/metrics`, `/healthz` e `/readyz` em `127.0.0.1` (ou `WFE_METRICS_HOST`). Não há senha: nunca publique essa porta. Sem a variável, fica desligado. Nenhum rótulo leva usuário, partida ou token.
- **`WFE_SERVER_NAME`** identifica o servidor nos registros de falha; sem ela, vale o nome da máquina.
- **Alertas:** o processo principal avalia as regras a cada minuto e escreve no log quando um alerta surge e quando passa. Com vários processos, cada um escreve o seu. Ninguém é avisado: falta ligar o log a um serviço. Os limiares, em `src/app/alerts.ts`, são **provisórios**.
- **Ausência não é prova de abuso.** O resumo aponta clubes para investigar; internet ruim produz os mesmos números.
- **Limites da conferência:** o replay é por amostra, e partida de outra versão do motor aparece como não julgada. Quem alterar partida, registro, evento e trilha de forma coerente não é detectado, porque o hash não é assinatura.

## Pendências conhecidas

- Não há tempo limite para consulta ao banco nem para esperar uma conexão: banco travado prende as requisições.
- Os limites de uso são por processo e somem ao reiniciar.
- Um treinador pode dar até 10 ordens por segundo durante toda a partida; falta um limite próprio para ordens.
- Um evento que sempre falhe trava a fila do seu consumidor e as seguintes. Há alerta, mas não há desvio automático.
- Sessões vencidas ou encerradas não são apagadas do banco.
- O usuário do banco é um só, com todos os poderes.

## LGPD

Coletar o mínimo: identificador, apelido, idioma e nome do aparelho; o e-mail fica no provedor. Registros de auditoria guardam o número do usuário, não o nome, para permitir exclusão sem destruir o histórico do mundo. Exportação e exclusão estão implementadas. A exclusão remove apelido, vínculo, sessões, cargos e presença; o número da conta permanece no histórico. Cópias de segurança e a conta no provedor precisam de política própria. Se houver público menor de idade, é preciso avaliação jurídica antes do lançamento.

## Segredos

Nunca no repositório. Desenvolvimento usa variáveis de ambiente.

## Revisão independente (29/12/2026)

Dois revisores leram e atacaram o código das fases B a G. Em 8 rodadas de quedas e trocas de servidor provocadas, com cerca de 24 mil quadros e 10 mil ordens confirmadas, nenhuma ordem se perdeu e nenhum quadro foi contradito. Os defeitos achados em volta disso foram corrigidos, cada um com teste em `resilience.test.ts`:

- conexão com o banco que morre em silêncio agora vence em 4 s e a partida é retomada; com muitas conexões mortas pode levar algumas dezenas de segundos;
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

Todos têm teste, menos três: as conexões de banco separadas, o corte após 10 s e a conferência com banco instável. Não verificado: rede real com perda, proxy, cliente Unreal e mistura de versões do servidor.
