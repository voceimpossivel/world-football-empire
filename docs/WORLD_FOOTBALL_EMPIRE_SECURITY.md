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
| Token de login forjado, vencido ou repetido | assinatura assimétrica, emissor, público, idade máxima de 10 min, uso único | testado |
| Alterar partida encerrada | gatilhos no banco, também contra `TRUNCATE` | testado |
| Vazamento do banco | só o SHA-256 do token de sessão é guardado | testado |
| Script de terceiros na interface | política de conteúdo só aceita script próprio; nenhum HTML montado com dados | adotado; os testes falham se houver violação |
| Excesso de tentativas | limite por endereço no login e por usuário nas demais rotas | testado, só para um processo |
| Conta falsa, conluio, automação | análise de comportamento com revisão humana | etapas 46 e 59 |
| Roubo de conta | lista de aparelhos e revogação testadas; MFA fica no provedor | parcial |

## Contas e sessões

O provedor confirma quem é a pessoa; nós trocamos o token dele por uma sessão própria, aleatória, que pode ser encerrada na hora. A sessão vence após 30 dias sem uso ou 180 dias no total. Não guardamos senha nem e-mail.

**Não exponha à internet ainda:** faltam HTTPS, provedor real e revisão de segurança. `WFE_TRUST_PROXY=1` só pode ser ligado atrás de um proxy próprio.

## LGPD

Coletar o mínimo: identificador, apelido, idioma e nome do aparelho; o e-mail fica no provedor. Registros de auditoria guardam o número do usuário, não o nome, para permitir exclusão sem destruir o histórico do mundo. Exportação e exclusão estão implementadas. A exclusão remove apelido, vínculo, sessões, cargos e presença; o número da conta permanece no histórico. Cópias de segurança e a conta no provedor precisam de política própria. Se houver público menor de idade, é preciso avaliação jurídica antes do lançamento.

## Segredos

Nunca no repositório. Desenvolvimento usa variáveis de ambiente.
