/**
 * ts-awaitable-map
 *
 * A Map where .get() returns a promise if the key isn't set yet.
 * Coordinate producers and consumers without explicit events.
 */

/** Options for AwaitableMap construction */
export interface AwaitableMapOptions<K> {
  /**
   * Custom equality function for key comparison.
   * Defaults to Map's native comparison (SameValueZero).
   */
  keyEquals?: (a: K, b: K) => boolean;

  /**
   * Maximum time in milliseconds a consumer will wait for a value.
   * If the value is not set within this time, the promise rejects with a TimeoutError.
   * Default: undefined (wait forever)
   */
  timeoutMs?: number;
}

/** A pending entry — someone is waiting for this key */
interface PendingEntry<V> {
  resolve: (value: V) => void;
  reject: (reason: Error) => void;
  timer?: ReturnType<typeof setTimeout>;
}

/** Stats about the map's current state */
export interface AwaitableMapStats {
  /** Number of resolved (set) entries */
  resolved: number;
  /** Number of pending (awaited but not yet set) entries */
  pending: number;
}

/**
 * AwaitableMap — a Map<K, V> where `.get()` returns a Promise<V>
 * if the key is not yet present. Producers call `.set()` to resolve
 * waiting consumers. Supports cancellation, timeouts, and rejection.
 *
 * @typeParam K - Key type
 * @typeParam V - Value type
 *
 * @example
 * ```ts
 * const map = new AwaitableMap<string, number>();
 *
 * // Consumer waits (returns a Promise)
 * const value = await map.get("key"); // hangs until set
 *
 * // Producer resolves
 * map.set("key", 42);
 * ```
 */
export class AwaitableMap<K, V> {
  private store = new Map<K, V>();
  private pending = new Map<K, PendingEntry<V>[]>();
  private timeoutMs?: number;

  constructor(options?: AwaitableMapOptions<K>) {
    this.timeoutMs = options?.timeoutMs;
  }

  /**
   * Get a value by key. If the key is already set, returns a resolved Promise.
   * If not, returns a Promise that resolves when `.set()` is called for that key.
   *
   * @param key - The key to look up
   * @returns A Promise resolving to the value
   */
  get(key: K): Promise<V> {
    if (this.store.has(key)) {
      return Promise.resolve(this.store.get(key) as V);
    }

    return new Promise<V>((resolve, reject) => {
      const entry: PendingEntry<V> = { resolve, reject };

      if (this.timeoutMs !== undefined && this.timeoutMs > 0) {
        entry.timer = setTimeout(() => {
          this.removePending(key, entry);
          reject(
            new AwaitableMapTimeoutError(
              `AwaitableMap: timed out waiting for key "${String(key)}" after ${this.timeoutMs}ms`
            )
          );
        }, this.timeoutMs);
      }

      const list = this.pending.get(key);
      if (list) {
        list.push(entry);
      } else {
        this.pending.set(key, [entry]);
      }
    });
  }

  /**
   * Get a value synchronously. Returns the value if set, or `undefined` if not.
   *
   * @param key - The key to look up
   * @returns The value if present, otherwise undefined
   */
  getSync(key: K): V | undefined {
    return this.store.get(key);
  }

  /**
   * Set a value for a key. Immediately resolves all pending Promises
   * waiting on this key.
   *
   * @param key - The key to set
   * @param value - The value to associate
   */
  set(key: K, value: V): void {
    this.store.set(key, value);
    this.flushPending(key, value);
  }

  /**
   * Check if a key has a resolved value.
   *
   * @param key - The key to check
   * @returns true if the key has a set value
   */
  has(key: K): boolean {
    return this.store.has(key);
  }

  /**
   * Check if there are consumers waiting for a key.
   *
   * @param key - The key to check
   * @returns true if consumers are awaiting this key
   */
  hasPending(key: K): boolean {
    const list = this.pending.get(key);
    return list !== undefined && list.length > 0;
  }

  /**
   * Delete a resolved value. Does NOT reject pending consumers.
   * Use `reject()` to fail pending consumers for a key.
   *
   * @param key - The key to delete
   * @returns true if the value existed and was deleted
   */
  delete(key: K): boolean {
    return this.store.delete(key);
  }

  /**
   * Reject all pending consumers for a given key with an error.
   * The key's resolved value (if any) is also removed.
   *
   * @param key - The key to reject
   * @param reason - Optional error message (default: "Key rejected")
   */
  reject(key: K, reason?: string): void {
    this.store.delete(key);
    const list = this.pending.get(key);
    if (list) {
      this.pending.delete(key);
      const error = new AwaitableMapError(
        reason ?? `AwaitableMap: key "${String(key)}" was rejected`
      );
      for (const entry of list) {
        if (entry.timer) clearTimeout(entry.timer);
        entry.reject(error);
      }
    }
  }

  /**
   * Clear all resolved values. Pending consumers are NOT rejected;
   * they will continue to wait. Use `rejectAll()` to also fail consumers.
   */
  clear(): void {
    this.store.clear();
  }

  /**
   * Clear all resolved values AND reject all pending consumers.
   *
   * @param reason - Optional error message
   */
  rejectAll(reason?: string): void {
    const msg =
      reason ?? "AwaitableMap: all pending entries were rejected (rejectAll)";
    for (const [, list] of this.pending) {
      for (const entry of list) {
        if (entry.timer) clearTimeout(entry.timer);
        entry.reject(new AwaitableMapError(msg));
      }
    }
    this.pending.clear();
    this.store.clear();
  }

  /**
   * Number of resolved entries in the map.
   */
  get size(): number {
    return this.store.size;
  }

  /**
   * Get stats about the map's current state.
   */
  stats(): AwaitableMapStats {
    let pendingCount = 0;
    for (const list of this.pending.values()) {
      pendingCount += list.length;
    }
    return {
      resolved: this.store.size,
      pending: pendingCount,
    };
  }

  /**
   * Iterate over resolved entries as [key, value] pairs.
   */
  entries(): IterableIterator<[K, V]> {
    return this.store.entries();
  }

  /**
   * Iterate over resolved keys.
   */
  keys(): IterableIterator<K> {
    return this.store.keys();
  }

  /**
   * Iterate over resolved values.
   */
  values(): IterableIterator<V> {
    return this.store.values();
  }

  /**
   * Execute a callback for each resolved entry.
   */
  forEach(callback: (value: V, key: K, map: AwaitableMap<K, V>) => void): void {
    this.store.forEach((value, key) => callback(value, key, this));
  }

  /**
   * Wait for a key to be set, with an optional per-call timeout.
   * Returns the value once set. Useful for one-shot awaits without
   * keeping a reference to the map.
   *
   * @param key - Key to wait for
   * @param timeoutMs - Per-call timeout in ms (overrides constructor timeout)
   * @returns Promise resolving to the value
   */
  waitFor(key: K, timeoutMs?: number): Promise<V> {
    if (this.store.has(key)) {
      return Promise.resolve(this.store.get(key) as V);
    }

    const effectiveTimeout = timeoutMs ?? this.timeoutMs;

    return new Promise<V>((resolve, reject) => {
      const entry: PendingEntry<V> = { resolve, reject };

      if (effectiveTimeout !== undefined && effectiveTimeout > 0) {
        entry.timer = setTimeout(() => {
          this.removePending(key, entry);
          reject(
            new AwaitableMapTimeoutError(
              `AwaitableMap: timed out waiting for key "${String(key)}" after ${effectiveTimeout}ms`
            )
          );
        }, effectiveTimeout);
      }

      const list = this.pending.get(key);
      if (list) {
        list.push(entry);
      } else {
        this.pending.set(key, [entry]);
      }
    });
  }

  private flushPending(key: K, value: V): void {
    const list = this.pending.get(key);
    if (list) {
      this.pending.delete(key);
      for (const entry of list) {
        if (entry.timer) clearTimeout(entry.timer);
        entry.resolve(value);
      }
    }
  }

  private removePending(key: K, entry: PendingEntry<V>): void {
    const list = this.pending.get(key);
    if (!list) return;
    const idx = list.indexOf(entry);
    if (idx !== -1) {
      list.splice(idx, 1);
    }
    if (list.length === 0) {
      this.pending.delete(key);
    }
  }
}

/** Base error for AwaitableMap rejections */
export class AwaitableMapError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AwaitableMapError";
  }
}

/** Error thrown when a waitFor/get call times out */
export class AwaitableMapTimeoutError extends AwaitableMapError {
  constructor(message: string) {
    super(message);
    this.name = "AwaitableMapTimeoutError";
  }
}
