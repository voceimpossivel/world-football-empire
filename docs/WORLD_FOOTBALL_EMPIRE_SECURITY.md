# Segurança e integridade

## Ameaças e respostas

| Ameaça | Resposta | Estado |
|---|---|---|
| Cliente altera resultado ou atributos | cliente só envia comandos; servidor simula | implementado no núcleo e backend |
| Repetição de comando ou pagamento | chave de idempotência única no banco | testado |
| Comandar o clube de outro | cargo conferido na mesma transação | testado |
| Trocar dados da partida depois | registros imutáveis e verificação por replay | testado |
| Ver a tática do rival | snapshots só com o visível | planejado, etapa 28 |
| Injeção SQL | consultas parametrizadas | adotado |
| Conta falsa, conluio, automação | análise de comportamento com revisão humana | etapas 46 e 59 |
| Roubo de conta | provedor de autenticação, MFA | etapa 02 |

**Hoje não há autenticação.** `userId` chega como parâmetro interno; nada deve ser exposto à internet antes da etapa 02.

## LGPD

Coletar o mínimo: identificador, e-mail no provedor de autenticação, idioma. Registros de auditoria guardam o número do usuário, não o nome, para permitir exclusão sem destruir o histórico do mundo. Política de retenção, exportação e exclusão: etapa 02. Se houver público menor de idade, é preciso avaliação jurídica antes do lançamento.

## Segredos

Nunca no repositório. Desenvolvimento usa variáveis de ambiente.
