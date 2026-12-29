# Progresso

Atualizado em 29/12/2026. Uma etapa só é concluída pelos nove critérios da seção 46.

**Concluídas: 0 de 60. Em andamento: etapa 01.**

| Primeira missão (seção 50) | Estado |
|---|---|
| 1 a 4. Ambiente, ferramentas, Unreal, limitações | feito; falta o modelo da placa, RAM e disco do PC Windows |
| 5 a 7. Arquitetura, comunicação, autoridade | definidas; autoridade e ordem de comandos provadas em lote, não em rede |
| 8. Dados essenciais | modelo criado e testado no PostgreSQL 16 |
| 9. Plano da fatia | em ROADMAP |
| 10. Etapa 01 | iniciada |

## Etapa 01

- [x] Módulos, dependências e eventos em contrato verificado por teste
- [x] Limites entre módulos no código e no banco
- [x] Núcleo de simulação com tempo fixo e replay
- [x] Primeira medição de custo por tick e tamanho de snapshot
- [x] Contrato de API versionado (`docs/api/v1.json`) e política de erros
- [ ] Integração contínua em repositório remoto (escrita em `.github/workflows/check.yml`, ainda nunca executada)
- [ ] Hash de referência conferido no Windows
- [ ] Revisão do dono do projeto

## Código antecipado de etapas futuras

Existe para testar a arquitetura e **não conta como etapa feita**: tabelas de várias áreas (03, 05 a 08), eventos (04), voo da bola (15), ordem de comandos (29), lançamentos contábeis (39).

## Registro

- 29/12/2026: contrato de API v1, catálogo de erros e servidor HTTP sem autenticação real.
- 29/12/2026: ambiente analisado, arquitetura definida, núcleo, backend e banco iniciados, 12 documentos criados.
