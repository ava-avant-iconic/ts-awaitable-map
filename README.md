# ts-awaitable-map

A Map where `.get()` returns a Promise if the key isn't set yet — coordinate producers and consumers without explicit events.

## Why?

When building async systems, you often need one part of your code to produce a value and another to consume it. Patterns like EventEmitter or manual Promise construction work but add boilerplate. `AwaitableMap` gives you a dead-simple Map API where consumers just `await map.get(key)` — if the value isn't there yet, they wait. When a producer calls `map.set(key, value)`, all waiting consumers resolve immediately.

## Install

```bash
npm install ts-awaitable-map
```

## Usage

### Basic producer/consumer

```ts
import { AwaitableMap } from "ts-awaitable-map";

const map = new AwaitableMap<string, number>();

// Consumer — hangs until value is set
const value = await map.get("result");

// Producer — resolves the waiting consumer
map.set("result", 42);
```

### Multiple consumers

```ts
const map = new AwaitableMap<string, string>();

// Three consumers waiting on the same key
const [a, b, c] = await Promise.all([
  map.get("config"),
  map.get("config"),
  map.get("config"),
]);

// One set resolves all three
map.set("config", "production");
```

### Timeouts

```ts
// Global timeout via constructor
const map = new AwaitableMap<string, Data>({ timeoutMs: 5000 });

try {
  const data = await map.get("slow-key");
} catch (err) {
  // AwaitableMapTimeoutError after 5s
}

// Per-call timeout
const result = await map.waitFor("key", 3000);
```

### Rejection

```ts
const map = new AwaitableMap<string, number>();

const promise = map.get("bad-key");
map.reject("bad-key", "Something went wrong");

await expect(promise).rejects.toThrow("Something went wrong");
```

### Synchronous access

```ts
map.set("key", 1);
map.getSync("key"); // 1
map.getSync("missing"); // undefined
map.has("key"); // true
map.hasPending("other"); // false
```

## API

| Method | Description |
|--------|-------------|
| `get(key)` | Returns a Promise — resolves immediately if key is set, otherwise waits |
| `getSync(key)` | Returns value or `undefined` synchronously |
| `set(key, value)` | Sets value and resolves all pending consumers |
| `has(key)` | Checks if a resolved value exists |
| `hasPending(key)` | Checks if consumers are waiting |
| `delete(key)` | Removes a resolved value (does not reject pending) |
| `reject(key, reason?)` | Rejects all pending consumers and removes the value |
| `waitFor(key, timeoutMs?)` | One-shot wait with optional per-call timeout |
| `clear()` | Clears all resolved values |
| `rejectAll(reason?)` | Clears everything and rejects all pending consumers |
| `size` | Number of resolved entries |
| `stats()` | Returns `{ resolved, pending }` counts |
| `keys()` / `values()` / `entries()` / `forEach()` | Standard Map iteration |

## Error Types

- `AwaitableMapError` — base error for rejections
- `AwaitableMapTimeoutError` — extends AwaitableMapError, thrown on timeout

## Zero Dependencies

No runtime dependencies. Just TypeScript and your runtime.

## License

MIT
