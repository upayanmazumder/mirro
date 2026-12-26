import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

type HeaderRule = { source: string; headers: { key: string; value: string }[] };
const config = JSON.parse(
  readFileSync(resolve(import.meta.dirname, "../vercel.json"), "utf8"),
) as {
  headers: HeaderRule[];
  rewrites: { source: string; destination: string }[];
  git?: { deploymentEnabled?: boolean | Record<string, boolean> };
};

function headersFor(source: string): Map<string, string> {
  const rule = config.headers.find((entry) => entry.source === source);
  return new Map(rule?.headers.map(({ key, value }) => [key, value]));
}

function directives(csp: string): Map<string, string> {
  return new Map(
    csp.split(";").map((part) => {
      const [name = "", ...values] = part.trim().split(/\s+/);
      return [name, values.join(" ")];
    }),
  );
}

describe("vercel.json security headers", () => {
  const headers = headersFor("/(.*)");

  it("sets a strict content security policy", () => {
    const csp = directives(headers.get("Content-Security-Policy") ?? "");
    expect(csp.get("default-src")).toBe("'self'");
    expect(csp.get("script-src")).toBe("'self'");
    expect(csp.get("object-src")).toBe("'none'");
    expect(csp.get("frame-ancestors")).toBe("'none'");
    expect(csp.get("base-uri")).toBe("'self'");
    // Board previews render from blob URLs.
    expect(csp.get("img-src")).toBe("'self' data: blob: https:");
    expect(csp.get("connect-src")).toBe(
      "'self' https://api-mirro.upayan.dev wss://sync-mirro.upayan.dev",
    );
  });

  it("sets the referrer, content type, and permissions headers", () => {
    expect(headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(headers.get("Permissions-Policy")).toContain("camera=()");
    expect(headers.get("Permissions-Policy")).toContain("microphone=(self)");
  });

  it("caches hashed assets for a year and revalidates the entry files", () => {
    expect(headersFor("/assets/(.*)").get("Cache-Control")).toBe(
      "public, max-age=31536000, immutable",
    );
    expect(headersFor("/index.html").get("Cache-Control")).toBe("no-cache");
    expect(headersFor("/sw.js").get("Cache-Control")).toBe("no-cache");
  });

  it("rewrites the API to the cluster and every other path to the app", () => {
    expect(config.rewrites).toEqual([
      {
        source: "/api/:path*",
        destination: "https://api-mirro.upayan.dev/api/:path*",
      },
      { source: "/(.*)", destination: "/index.html" },
    ]);
  });
});

describe("vercel.json git deployments", () => {
  it("deploys main only", () => {
    // Vercel deploys a branch when any matching rule is true, so "main" wins over "**". A single "*" would not match branch names with a slash.
    expect(config.git?.deploymentEnabled).toEqual({ main: true, "**": false });
  });
});
