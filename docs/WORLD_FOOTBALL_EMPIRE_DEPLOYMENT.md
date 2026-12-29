# Implantação

**Estado: nada está implantado.** O projeto roda localmente por `scripts/check.sh`.

## Ambientes planejados

Desenvolvimento → homologação → produção. Mesmo artefato nos três; só a configuração muda.

- **Backend:** um processo Node atrás de proxy HTTPS.
- **Servidor de partida:** executável Linux sem Unreal, um processo por partida.
- **Banco:** PostgreSQL gerenciado, com recuperação para um instante. Precisa da extensão `btree_gist`.
- **Cliente:** compilado no Windows com Unreal; distribuição a definir.

## Regras

- Migrações só avançam e são compatíveis com a versão anterior do código durante a troca.
- Partida em andamento termina na versão do motor em que começou. A versão fica gravada e o backend recusa executar outra.
- **Consequência:** é preciso guardar o executável de cada versão do motor enquanto quisermos reproduzir partidas antigas.
- Integração contínua: executar `scripts/check.sh` a cada mudança, assim que houver repositório remoto.

## Custos conhecidos

Unreal: sem royalties até US$ 1 milhão de receita bruta do produto, 5% acima disso ([licença](https://www.unrealengine.com/en-US/license)). Hospedagem não foi orçada.
