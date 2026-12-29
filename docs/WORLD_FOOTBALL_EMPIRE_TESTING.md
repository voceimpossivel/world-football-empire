# Testes

`./scripts/check.sh` roda tudo com um PostgreSQL temporário.

## Resultado em 29/12/2026 

| Conjunto | Resultado |
|---|---|
| Núcleo C++, g++ 13 e clang 18 | 64 de 64 verificações em cada |
| Núcleo com AddressSanitizer e UBSan | 64 de 64 |
| Núcleo com `-O3` e instruções FMA | mesmo hash de referência |
| Verificação de tipos | sem erros |
| Núcleo no Windows, MSVC (GitHub Actions) | 64 de 64, mesmo hash de referência |
| Backend com PostgreSQL 16 | 29 de 29 testes |

## O que é coberto

- Bola contra soluções analíticas: alcance no vácuo, altura do quique, distância de rolamento, simetria do efeito.
- Determinismo, ordem de chegada irrelevante, comando ao vivo igual a comando em lote.
- Comandos simultâneos, repetidos, atrasados, inválidos e sem permissão.
- Contrato duplo em corrida, contabilidade desbalanceada, conclusão dupla de partida, falha de consumidor.
- API v1: contrato publicado, cada código de erro, repetição, tamanho máximo, nenhum detalhe interno na resposta.
- Contas: tokens forjados, vencidos, de outro emissor ou repetidos; primeiro acesso simultâneo; revogação; expiração; reinício do processo real; exclusão conferida em todas as tabelas.
- Toda rota não pública recusa quem não entrou.
- Regras de módulos e banco. Foi introduzida uma importação proibida de propósito e o teste falhou, como devia.

## O que não é coberto

Unreal, backend no Windows, provedor de login real, rede real, carga, queda do banco no meio da gravação, restauração de cópia, segurança por terceiros e qualquer comportamento de futebol.

## Hash de referência

`WFE_GOLDEN` muda somente quando a regra do motor muda, junto com `kRulesVersion`. Mudança inesperada é defeito.
