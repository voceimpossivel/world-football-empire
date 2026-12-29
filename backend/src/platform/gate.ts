import { AppError } from './errors.ts';

interface Waiter { key: string; go: () => void; timer: NodeJS.Timeout }
/**
 * Poucas operações pesadas de cada vez neste processo, e menos ainda por pessoa. Quem espera a vez não ocupa conexão do banco: é isso que
 * mantém o resto da API respondendo. Fila cheia ou espera longa demais viram rate_limited. Vale para um processo.
 */
export class Gate {
  readonly #slots: number; readonly #perKey: number; readonly #queue: number; readonly #waitMs: number;
  readonly #running = new Map<string, number>();
  readonly #waiting: Waiter[] = [];
  #busy = 0;
  /** queue: quantas esperam no processo; por pessoa, no máximo o dobro das que ela pode rodar. */
  constructor(o: { slots?: number; perKey?: number; queue?: number; waitMs?: number } = {}) {
    this.#slots = o.slots ?? 4; this.#perKey = o.perKey ?? 2; this.#queue = o.queue ?? 64; this.#waitMs = o.waitMs ?? 3000;
  }

  async run<T>(key: string, work: () => Promise<T>): Promise<T> {
    if (!this.#fits(key)) await this.#wait(key);
    this.#busy++; this.#running.set(key, (this.#running.get(key) ?? 0) + 1);
    try { return await work(); } finally {
      this.#busy--;
      const n = this.#running.get(key)! - 1;
      if (n) this.#running.set(key, n); else this.#running.delete(key);
      const i = this.#waiting.findIndex((w) => this.#fits(w.key));
      // A vaga passa de mão em mão: go continua na mesma volta, antes de qualquer pedido novo.
      if (i >= 0) this.#waiting.splice(i, 1)[0]!.go();
    }
  }
  #fits(key: string): boolean { return this.#busy < this.#slots && (this.#running.get(key) ?? 0) < this.#perKey; }
  #wait(key: string): Promise<void> {
    const refused = (): Error => Object.assign(new AppError('rate_limited'), { retryAfter: 1 });
    if (this.#waiting.length >= this.#queue || this.#waiting.filter((w) => w.key === key).length >= 2 * this.#perKey) throw refused();
    return new Promise((ok, fail) => {
      const w: Waiter = { key, go: () => { clearTimeout(w.timer); ok(); }, timer: setTimeout(() => { this.#waiting.splice(this.#waiting.indexOf(w), 1); fail(refused()); }, this.#waitMs) };
      this.#waiting.push(w);
    });
  }
}
