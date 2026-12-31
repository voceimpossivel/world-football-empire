/**
 * Guarda o executável do motor em WFE_ENGINE_ARCHIVE com a versão que ele declara. Roda antes e depois de recompilar:
 * partida aberta ou marcada antes de uma atualização termina no motor com que foi criada.
 */
import { chmodSync, copyFileSync, mkdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { installedRunner, simulate, type EnginePlayer } from '../modules/engine/contract.ts';

const runner = installedRunner(), dir = process.env['WFE_ENGINE_ARCHIVE'];
if (!runner || !dir) throw new Error('WFE_MATCH_RUNNER and WFE_ENGINE_ARCHIVE are required');
const player: EnginePlayer = { maxSpeed: 8, accel: 4, stamina: .6 }, team = Array.from({ length: 11 }, () => player);
const v = await simulate({ seed: '1', pitchLength: 105, pitchWidth: 68, halfSeconds: 1, maxSubs: 0, surface: 'dry_grass', rosters: [team, team], commands: [] });
mkdirSync(dir, { recursive: true });
const file = join(dir, `wfe_match_runner-r${v.rulesVersion}-s${v.stateFormat}`);
copyFileSync(runner, `${file}.new`); chmodSync(`${file}.new`, 0o755); renameSync(`${file}.new`, file);
