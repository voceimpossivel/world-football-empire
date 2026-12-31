import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export interface EngineInput {
  /** Regras da partida: escolhem o executável arquivado delas, se houver. Sem elas, vale o motor instalado. */
  rules?: number;
  seed: string; pitchLength: number; pitchWidth: number; halfSeconds: number; maxSubs: number; surface: string;
  /** 1 casa cheia do mandante, 0 campo neutro (padrão), -1 torcida toda do visitante. */
  crowd?: number;
  /** Árbitro de vídeo na partida. */
  var?: boolean;
  /** Mata-mata: o que jogar se os 90 minutos, somados aos gols do jogo de ida, acabarem empatados. */
  extraTime?: boolean; shootout?: boolean; aggregate?: [number, number];
  rosters: [EnginePlayer[], EnginePlayer[]];
  commands: { receivedTick: string; team: number; seq: number; type: number; a: number; b: number; /** Só vale se o jogo estiver assim na hora; 0 ou ausente, sempre. Ver When em match.hpp. */ when?: number }[];
}
export interface EnginePlayer {
  maxSpeed: number; accel: number; stamina: number;
  /** De 0 a 1, e altura em metros. Sem eles, o motor usa um jogador médio (0,6 e 1,80 m). */
  skills?: { strength: number; passing: number; dribbling: number; finishing: number; tackling: number; positioning: number; goalkeeping: number; composure: number; height: number };
  /** Pé bom: -1 esquerdo, 1 direito; sem ele, os dois. */
  foot?: -1 | 1;
  /** Moral, de -1 a 1 (padrão 0), e fôlego com que entra, de 0 a 1 (padrão 1). Só valem junto com skills. */
  morale?: number; condition?: number;
}
export interface PlayerStats {
  goals: number; assists: number; shots: number; onTarget: number; passes: number; completed: number; tackles: number; tacklesWon: number;
  interceptions: number; fouls: number; saves: number; touches: number; distance: number;
  /** O dia do atleta, em milésimos da escala dos atributos: 0 é o normal dele. */
  day?: number;
}
export interface EngineResult {
  engineVersion: string; engineBuild: string; rulesVersion: number; stateFormat: number; ticks: number; hash: string;
  /** Hash encadeado nos ticks 0, trackPeriod, 2*trackPeriod...; 16 dígitos por ponto. */
  trackPeriod: number; track: string;
  /** [mandante, visitante]. Ausentes só em motores de regras 1, que não produziam gols. */
  score?: [number, number];
  /** Placar dos 90 minutos; `score` soma a prorrogação. Existe a partir das regras 4. */
  regularScore?: [number, number];
  /** Só quando houve disputa de pênaltis. Não entra em `score`. */
  penalties?: [number, number];
  /** Ticks de bola em jogo com cada equipe. */
  possession?: [number, number];
  /** Por equipe, na ordem do elenco. */
  players?: [PlayerStats[], PlayerStats[]];
  events: { tick: number; type: string; team: number; seq: number; detail: string }[];
}

/** [nome, 1 se for double, 64 bits em hexadecimal] */
export interface StateDump { fields: [string, 0 | 1, string][] }
export interface EngineOutput extends EngineResult { setup?: StateDump; dumps: StateDump[] }
export interface RunOptions { runner?: string; dump?: [from: number, to: number] }

export const installedRunner = (): string | undefined => process.env['WFE_MATCH_RUNNER'];

/**
 * Executável que joga ou reproduz partidas desta versão. WFE_ENGINE_ARCHIVE guarda um por versão já publicada, com o nome
 * wfe_match_runner-r<regras>-s<estado>; sem ele, vale o atual, e quem chama confere a versão que ele declara.
 * Partida ainda não encerrada não tem formato de estado gravado: vale o mais novo das regras dela.
 */
export function runnerFor(rules: number, stateFormat: number | null): string | undefined {
  const dir = process.env['WFE_ENGINE_ARCHIVE'];
  if (!dir || !existsSync(dir)) return installedRunner();
  const prefix = `wfe_match_runner-r${rules}-s`;
  const name = stateFormat !== null ? prefix + stateFormat
    : readdirSync(dir).filter((f) => f.startsWith(prefix) && /^\d+$/.test(f.slice(prefix.length))).sort((a, b) => Number(b.slice(prefix.length)) - Number(a.slice(prefix.length)))[0];
  return name && existsSync(join(dir, name)) ? join(dir, name) : installedRunner();
}
/** O motor com que uma partida destas regras é jogada. */
const engineOf = (rules: number | undefined): string | undefined => (rules === undefined ? installedRunner() : runnerFor(rules, null));

const skills = ({ skills: s, morale, condition, foot }: EnginePlayer): string =>
  s ? ` ${s.strength} ${s.passing} ${s.dribbling} ${s.finishing} ${s.tackling} ${s.positioning} ${s.goalkeeping} ${s.composure} ${s.height}${morale === undefined && condition === undefined && !foot ? '' : ` ${morale ?? 0} ${condition ?? 1}${foot ? ` ${foot}` : ''}`}` : '';

export const orderLine = (c: EngineInput['commands'][number]): string => `CMD ${c.receivedTick} ${c.team} ${c.seq} ${c.type} ${c.a} ${c.b}${c.when ? ` ${c.when}` : ''}`;
/** O motor de regras 1 exige mais um campo em MATCH: a máquina de bolas, sempre ligada. O atual ignora esse campo. */
export const protocol = (i: EngineInput): string => [
  `MATCH ${i.seed} ${i.pitchLength} ${i.pitchWidth} ${i.halfSeconds} ${i.maxSubs} ${i.surface}${i.rules === 1 ? ' 1' : i.extraTime || i.shootout ? ` ${i.crowd ?? 0} ${+!!i.var} ${+!!i.extraTime} ${+!!i.shootout} ${(i.aggregate ?? [0, 0]).join(' ')}` : i.var ? ` ${i.crowd ?? 0} 1` : i.crowd ? ` ${i.crowd}` : ''}`,
  ...i.rosters.flatMap((r, t) => r.map((p) => `PLAYER ${t} ${p.maxSpeed} ${p.accel} ${p.stamina}${skills(p)}`)),
  ...i.commands.map(orderLine),
  'RUN', '',
].join('\n');

/** Executa a partida no processo C++. O backend nunca calcula resultado esportivo. Aceita a entrada já em texto. */
export async function simulate(input: EngineInput | string, o: RunOptions = {}): Promise<EngineOutput> {
  const runner = o.runner ?? engineOf(typeof input === 'string' ? undefined : input.rules);
  if (!runner) throw new Error('WFE_MATCH_RUNNER is not set');
  let text = typeof input === 'string' ? input : protocol(input);
  if (o.dump) text = text.replace(/^RUN\r?$/m, `DUMP ${o.dump[0]} ${o.dump[1]}\nRUN`);
  const { code, out, err } = await new Promise<{ code: number | null; out: string; err: string }>((resolve, reject) => {
    const p = spawn(runner, { stdio: 'pipe', timeout: 60_000 });
    let out = '', err = '';
    p.stdout.setEncoding('utf8').on('data', (d: string) => { out += d; });
    p.stderr.setEncoding('utf8').on('data', (d: string) => { err += d; });
    p.on('error', reject);
    p.on('close', (code) => resolve({ code, out, err }));
    p.stdin.on('error', () => {}); // o código de saída já conta a história
    p.stdin.end(text);
  });
  if (code !== 0) throw new Error(`match runner failed (${code}): ${err.trim()}`);
  const rows = out.trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>);
  const last = rows.pop();
  if (last?.['result'] !== true) throw new Error('match runner returned no result');
  const { result: _, ...result } = last;
  const setup = rows.find((r) => 'setup' in r) as StateDump | undefined;
  return {
    ...(result as unknown as Omit<EngineResult, 'events'>), ...(setup ? { setup } : {}),
    dumps: rows.filter((r) => 'dump' in r) as unknown as StateDump[],
    events: rows.filter((r) => 'type' in r) as unknown as EngineResult['events'],
  };
}

export const runMatch = (i: EngineInput): Promise<EngineResult> => simulate(i);

const versions = new Map<string, Promise<number>>();
/** Versão das regras do motor instalado, perguntada a ele uma vez por processo com uma partida de um segundo. */
export function rulesVersion(): Promise<number> {
  const runner = installedRunner() ?? '';
  const player: EnginePlayer = { maxSpeed: 8, accel: 4, stamina: .6 }, team = Array.from({ length: 11 }, () => player);
  const asked = versions.get(runner)
    ?? simulate({ seed: '1', pitchLength: 105, pitchWidth: 68, halfSeconds: 1, maxSubs: 0, surface: 'dry_grass', rosters: [team, team], commands: [] }).then((r) => r.rulesVersion);
  versions.set(runner, asked);
  asked.catch(() => versions.delete(runner));
  return asked;
}
