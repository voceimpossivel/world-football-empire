/** Balde de fichas em memória. Vale para um processo; com vários, precisa de armazenamento comum. */
export class RateLimiter {
  readonly #buckets = new Map<string, { tokens: number; at: number }>();
  readonly #capacity: number;
  readonly #perSecond: number;
  readonly #maxKeys: number;
  constructor(capacity: number, perSecond: number, maxKeys = 50_000) {
    this.#capacity = capacity;
    this.#perSecond = perSecond;
    this.#maxKeys = maxKeys;
  }
  /** 0 se permitido; senão, segundos até a próxima tentativa. */
  take(key: string, now = Date.now()): number {
    const old = this.#buckets.get(key);
    const tokens = old ? Math.min(this.#capacity, old.tokens + ((now - old.at) / 1000) * this.#perSecond) : this.#capacity;
    const ok = tokens >= 1;
    this.#buckets.delete(key); // reinsere no fim: o Map fica em ordem de uso
    this.#buckets.set(key, { tokens: ok ? tokens - 1 : tokens, at: now });
    if (this.#buckets.size > this.#maxKeys) this.#buckets.delete(this.#buckets.keys().next().value!);
    return ok ? 0 : Math.ceil((1 - tokens) / this.#perSecond);
  }
}
