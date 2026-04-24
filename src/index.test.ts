import {
  AwaitableMap,
  AwaitableMapError,
  AwaitableMapTimeoutError,
} from "./index";

describe("AwaitableMap", () => {
  it("resolves immediately for already-set keys", async () => {
    const map = new AwaitableMap<string, number>();
    map.set("a", 1);
    const val = await map.get("a");
    expect(val).toBe(1);
  });

  it("resolves when a value is set after get() is called", async () => {
    const map = new AwaitableMap<string, number>();
    const promise = map.get("b");
    // Set after a small delay
    setTimeout(() => map.set("b", 42), 10);
    const val = await promise;
    expect(val).toBe(42);
  });

  it("resolves multiple consumers waiting on the same key", async () => {
    const map = new AwaitableMap<string, number>();
    const p1 = map.get("x");
    const p2 = map.get("x");
    const p3 = map.get("x");
    map.set("x", 99);
    const [v1, v2, v3] = await Promise.all([p1, p2, p3]);
    expect(v1).toBe(99);
    expect(v2).toBe(99);
    expect(v3).toBe(99);
  });

  it("supports getSync for synchronous access", () => {
    const map = new AwaitableMap<string, number>();
    expect(map.getSync("missing")).toBeUndefined();
    map.set("a", 10);
    expect(map.getSync("a")).toBe(10);
  });

  it("supports has() and hasPending()", async () => {
    const map = new AwaitableMap<string, number>();
    expect(map.has("a")).toBe(false);
    expect(map.hasPending("a")).toBe(false);

    map.set("a", 1);
    expect(map.has("a")).toBe(true);

    const p = map.get("b");
    expect(map.hasPending("b")).toBe(true);
    map.set("b", 2);
    await p;
    expect(map.hasPending("b")).toBe(false);
  });

  it("supports delete()", () => {
    const map = new AwaitableMap<string, number>();
    map.set("a", 1);
    expect(map.delete("a")).toBe(true);
    expect(map.has("a")).toBe(false);
    expect(map.delete("a")).toBe(false);
  });

  it("supports reject() for pending consumers", async () => {
    const map = new AwaitableMap<string, number>();
    const promise = map.get("bad");
    map.reject("bad", "custom error");
    await expect(promise).rejects.toThrow(AwaitableMapError);
    await expect(promise).rejects.toThrow("custom error");
  });

  it("reject() removes resolved value too", () => {
    const map = new AwaitableMap<string, number>();
    map.set("a", 1);
    map.reject("a", "gone");
    expect(map.has("a")).toBe(false);
  });

  it("supports rejectAll()", async () => {
    const map = new AwaitableMap<string, number>();
    const p1 = map.get("a");
    const p2 = map.get("b");
    map.set("c", 3);
    map.rejectAll("boom");
    await expect(p1).rejects.toThrow("boom");
    await expect(p2).rejects.toThrow("boom");
    expect(map.has("c")).toBe(false);
  });

  it("supports clear() (only clears resolved, not pending)", async () => {
    const map = new AwaitableMap<string, number>();
    const p = map.get("pending");
    map.set("resolved", 1);
    map.clear();
    expect(map.has("resolved")).toBe(false);
    // pending still exists
    expect(map.hasPending("pending")).toBe(true);
    // resolve it to clean up
    map.set("pending", 2);
    await p;
  });

  it("returns correct size and stats", async () => {
    const map = new AwaitableMap<string, number>();
    map.set("a", 1);
    map.set("b", 2);
    expect(map.size).toBe(2);
    const p = map.get("c");
    const stats = map.stats();
    expect(stats.resolved).toBe(2);
    expect(stats.pending).toBe(1);
    map.set("c", 3);
    await p;
  });

  it("supports iteration methods", () => {
    const map = new AwaitableMap<string, number>();
    map.set("a", 1);
    map.set("b", 2);
    expect([...map.keys()]).toEqual(["a", "b"]);
    expect([...map.values()]).toEqual([1, 2]);
    expect([...map.entries()]).toEqual([
      ["a", 1],
      ["b", 2],
    ]);
  });

  it("supports forEach", () => {
    const map = new AwaitableMap<string, number>();
    map.set("a", 1);
    map.set("b", 2);
    const collected: Array<[string, number]> = [];
    map.forEach((v, k) => collected.push([k, v]));
    expect(collected).toEqual([
      ["a", 1],
      ["b", 2],
    ]);
  });

  describe("timeout", () => {
    it("rejects with AwaitableMapTimeoutError on global timeout", async () => {
      const map = new AwaitableMap<string, number>({ timeoutMs: 50 });
      const promise = map.get("slow");
      await expect(promise).rejects.toThrow(AwaitableMapTimeoutError);
      await expect(promise).rejects.toThrow("timed out");
    });

    it("waitFor supports per-call timeout", async () => {
      const map = new AwaitableMap<string, number>();
      const promise = map.waitFor("slow", 30);
      await expect(promise).rejects.toThrow(AwaitableMapTimeoutError);
    });

    it("waitFor resolves before timeout", async () => {
      const map = new AwaitableMap<string, number>();
      const promise = map.waitFor("fast", 500);
      setTimeout(() => map.set("fast", 77), 10);
      const val = await promise;
      expect(val).toBe(77);
    });
  });

  describe("edge cases", () => {
    it("handles set after timeout gracefully", async () => {
      const map = new AwaitableMap<string, number>({ timeoutMs: 20 });
      const promise = map.get("x");
      await expect(promise).rejects.toThrow(AwaitableMapTimeoutError);
      // Setting after timeout should not throw
      map.set("x", 1);
      expect(map.getSync("x")).toBe(1);
    });

    it("reject uses default message", async () => {
      const map = new AwaitableMap<string, number>();
      const promise = map.get("key");
      map.reject("key");
      await expect(promise).rejects.toThrow('key "key" was rejected');
    });

    it("works with number keys", async () => {
      const map = new AwaitableMap<number, string>();
      const p = map.get(42);
      map.set(42, "answer");
      const val = await p;
      expect(val).toBe("answer");
    });

    it("works with object values", async () => {
      const map = new AwaitableMap<string, { name: string }>();
      const p = map.get("user");
      map.set("user", { name: "Alice" });
      const val = await p;
      expect(val.name).toBe("Alice");
    });

    it("waitFor resolves immediately for existing key", async () => {
      const map = new AwaitableMap<string, number>();
      map.set("ready", 10);
      const val = await map.waitFor("ready");
      expect(val).toBe(10);
    });
  });
});
