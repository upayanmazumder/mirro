import { describe, expect, it } from "vitest";
import { cacheKey, LruCache, textHash } from "./bitmap-cache";

describe("bitmap cache", () => {
  it("evicts the least recently used entries past the byte limit", () => {
    const cache = new LruCache<string>(100);
    cache.set("a", "A", 40);
    cache.set("b", "B", 40);
    expect(cache.get("a")).toBe("A");
    cache.set("c", "C", 40);
    expect(cache.get("b")).toBeUndefined();
    expect(cache.get("a")).toBe("A");
    expect(cache.bytes).toBe(80);
  });

  it("replaces, deletes, and skips entries larger than the limit", () => {
    const cache = new LruCache<string>(100);
    cache.set("a", "A", 40);
    cache.set("a", "A2", 60);
    expect(cache.bytes).toBe(60);
    cache.set("huge", "H", 200);
    expect(cache.get("huge")).toBeUndefined();
    cache.set("x|1", "X", 10);
    cache.deletePrefix("x|");
    expect(cache.get("x|1")).toBeUndefined();
    cache.delete("missing");
    cache.clear();
    expect(cache.bytes).toBe(0);
  });

  it("builds keys from the id, content hash, size, and zoom bucket", () => {
    expect(cacheKey("id", "h", 10, 20, 0.5)).toBe("id|h|10|20|0.5");
    expect(textHash("hello")).toBe(textHash("hello"));
    expect(textHash("hello")).not.toBe(textHash("hellp"));
  });
});
