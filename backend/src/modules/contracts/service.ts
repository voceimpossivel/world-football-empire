import type { Tx } from '../../platform/db.ts';
import { publish } from '../../platform/events.ts';
import type { Deal, Offer } from './read.ts';

export interface Replaced { oldWageCentsMonth: string; oldUntil: string }

/** O contrato com `from` acaba na véspera de `on`, antes do prazo, e o novo, com `to`, começa em `on`. Nulo, sem mudar nada, se não há contrato com `from` nesse dia. */
export async function replaceContract(tx: Tx, p: { universeId: string; playerId: string; from: string; to: string; on: string; until: string; wageCentsMonth: string }): Promise<Replaced | null> {
  const old = (await tx.query<{ id: string; wage: string; until: string }>(
    `SELECT id, wage_cents_month::text wage, upper(period)::text "until" FROM contracts.contract
     WHERE player_id = $1 AND club_id = $2 AND period @> $3::date AND lower(period) < $3::date FOR UPDATE`, [p.playerId, p.from, p.on])).rows[0];
  if (!old) return null;
  await tx.query('UPDATE contracts.contract SET period = daterange(lower(period), $2::date) WHERE id = $1', [old.id, p.on]);
  await tx.query('INSERT INTO contracts.contract (universe_id, club_id, player_id, period, wage_cents_month) VALUES ($1,$2,$3,daterange($4::date, $5::date),$6)',
    [p.universeId, p.to, p.playerId, p.on, p.until, p.wageCentsMonth]);
  return { oldWageCentsMonth: old.wage, oldUntil: old.until };
}

/** Contrato com quem está livre. O banco recusa se outro clube chegou antes. */
export async function signContract(tx: Tx, p: { universeId: string; clubId: string; playerId: string; on: string; until: string; wageCentsMonth: string }): Promise<string> {
  const id = (await tx.query<{ id: string }>('INSERT INTO contracts.contract (universe_id, club_id, player_id, period, wage_cents_month) VALUES ($1,$2,$3,daterange($4::date, $5::date),$6) RETURNING id',
    [p.universeId, p.clubId, p.playerId, p.on, p.until, p.wageCentsMonth])).rows[0]!.id;
  await publish(tx, { type: 'contracts.contract_signed', version: 1, source: 'contracts', universeId: p.universeId, dedupeKey: `contract-signed:${id}`, data: { contractId: id, clubId: p.clubId, playerId: p.playerId, startsOn: p.on, until: p.until } });
  return id;
}

export async function recordOffer(tx: Tx, o: Offer): Promise<void> {
  await tx.query(
    `INSERT INTO contracts.offer (universe_id, club_id, player_id, kind, made_on, month, attempt, contract_id, category, old_wage_cents_month, wage_cents_month, contract_until, outcome, reason, asked_wage_cents_month, asked_until)
     VALUES ($1,$2,$3,$4,$5::date,extract(year FROM $5::date) * 100 + extract(month FROM $5::date),$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
    [o.universeId, o.clubId, o.playerId, o.kind, o.madeOn, o.attempt, o.contractId, o.category, o.oldWageCentsMonth, o.wageCentsMonth, o.contractUntil, o.outcome, o.reason, o.askedWageCentsMonth, o.askedUntil]);
  if (o.outcome === 'accepted' && o.kind === 'renewal') await publish(tx, {
    type: 'contracts.contract_renewed', version: 1, source: 'contracts', universeId: o.universeId, dedupeKey: `contract-renewed:${o.contractId}`, data: { contractId: o.contractId, clubId: o.clubId, playerId: o.playerId, until: o.contractUntil },
  });
}

/** Encerra o contrato no fim do dia. A multa já precisa estar lançada: o banco confere no commit. */
export async function releasePlayer(tx: Tx, universeId: string, day: string, d: Deal, r: { category: string; injured: boolean; severanceCents: bigint; transactionId: string }): Promise<void> {
  await tx.query('UPDATE contracts.contract SET period = daterange(lower(period), $2::date + 1) WHERE id = $1', [d.id, day]);
  await tx.query(
    `INSERT INTO contracts.release (contract_id, universe_id, club_id, player_id, released_on, category, wage_cents_month, contract_until, injured, severance_cents, transaction_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [d.id, universeId, d.clubId, d.playerId, day, r.category, d.wageCentsMonth, d.until, r.injured, r.severanceCents, r.transactionId]);
  await publish(tx, { type: 'contracts.player_released', version: 1, source: 'contracts', universeId, dedupeKey: `player-released:${d.id}`, data: { contractId: d.id, clubId: d.clubId, playerId: d.playerId, releasedOn: day, severanceCents: String(r.severanceCents) } });
}
