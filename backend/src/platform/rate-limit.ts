/** Um assinante IPv6 recebe um /64 inteiro: contar por endereço lhe daria tentativas infinitas. */
export function addressKey(address: string): string {
  const ip = /^\[(.+)\](?::\d+)?$/.exec(address)?.[1] ?? /^(\d+\.\d+\.\d+\.\d+):\d+$/.exec(address)?.[1] ?? address; // há proxies que anexam a porta
  const v4 = /^(?:::ffff:)?(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1];
  if (v4 || !ip.includes(':')) return v4 ?? ip;
  const [head, tail] = ip.toLowerCase().split('%')[0]!.split('::') as [string, string | undefined];
  const left = head ? head.split(':') : [], right = tail ? tail.split(':') : [];
  const all = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return `${all.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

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
  #tokens(key: string, now: number): number {
    const old = this.#buckets.get(key);
    return old ? Math.min(this.#capacity, old.tokens + ((now - old.at) / 1000) * this.#perSecond) : this.#capacity;
  }
  #wait(tokens: number): number { return tokens >= 1 ? 0 : Math.ceil((1 - tokens) / this.#perSecond); }
  /** O mesmo que `take`, sem gastar ficha. */
  peek(key: string, now = performance.now()): number { return this.#wait(this.#tokens(key, now)); }
  /** 0 se permitido; senão, segundos até a próxima tentativa. Relógio monotônico: acertar a hora da máquina não prende ninguém. */
  take(key: string, now = performance.now()): number {
    const tokens = this.#tokens(key, now);
    const ok = tokens >= 1;
    this.#buckets.delete(key); // reinsere no fim: o Map fica em ordem de uso
    this.#buckets.set(key, { tokens: ok ? tokens - 1 : tokens, at: now });
    if (this.#buckets.size > this.#maxKeys) this.#buckets.delete(this.#buckets.keys().next().value!);
    return this.#wait(tokens);
  }
  /** Devolve a ficha de um `take`. */
  refund(key: string): void {
    const b = this.#buckets.get(key);
    if (b) b.tokens = Math.min(this.#capacity, b.tokens + 1);
  }
}
