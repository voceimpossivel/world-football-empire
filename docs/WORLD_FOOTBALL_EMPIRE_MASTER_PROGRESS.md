# Progresso

Atualizado em 29/12/2026. Uma etapa só é concluída pelos nove critérios da seção 46.

**Concluídas: 0 de 60. Em andamento: etapas 01 (falta a revisão do dono do projeto) e 02.**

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
- [x] Integração contínua no GitHub, em Linux e Windows
- [x] Hash de referência conferido no Windows (MSVC), idêntico ao do Linux
- [ ] Revisão do dono do projeto

## Etapa 02

- [x] Entrada por provedor OpenID Connect, com assinatura, emissor, público, validade e uso único conferidos
- [x] Sessões com expiração, lista de aparelhos e revogação imediata
- [x] Perfil com apelido único
- [x] Presença visível entre administradores do mesmo clube
- [x] Exportar e apagar a conta
- [x] Limite de tentativas, em memória, para um processo
- [ ] Provedor real escolhido e configurado (até aqui só um provedor local de teste)
- [ ] Entrada por um cliente real; não há tela de login
- [ ] Ambiente publicado com HTTPS

## Código antecipado de etapas futuras

Existe para testar a arquitetura e **não conta como etapa feita**: tabelas de várias áreas (03, 05 a 08), eventos (04), voo da bola (15), ordem de comandos (29), lançamentos contábeis (39).

## Consolidação técnica (fases A a G)

Matriz e plano em [auditoria técnica](WORLD_FOOTBALL_EMPIRE_TECHNICAL_AUDIT.md).

- [x] Fase A: hash do estado inteiro, trilha, primeira divergência, travas numéricas, versões
- [ ] Fases B a G

## Registro

- 29/12/2026: auditoria técnica e fase A (determinismo).
- 29/12/2026: integração contínua ativa; contas, sessões e presença implementadas no backend.
- 29/12/2026: contrato de API v1, catálogo de erros e servidor HTTP.
- 29/12/2026: ambiente analisado, arquitetura definida, núcleo, backend e banco iniciados, 12 documentos criados.
