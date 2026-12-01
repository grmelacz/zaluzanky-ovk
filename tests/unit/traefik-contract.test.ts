import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../..", import.meta.url));

async function read(path: string) {
  return readFile(new URL(path, `file://${root}/`), "utf8");
}

describe("public Traefik example", () => {
  it("keeps ingress separate, loopback routed, and access logs sanitized", async () => {
    const [compose, staticConfig, dynamic] = await Promise.all([
      read("docs/traefik.compose.example.yml"),
      read("docs/traefik.static.example.yml"),
      read("docs/traefik.dynamic.example.yml"),
    ]);
    expect(compose).toContain("network_mode: host");
    expect(compose).not.toContain("docker.sock");
    expect(staticConfig).toContain("RequestPath: drop");
    expect(staticConfig).toContain("ClientUsername: drop");
    expect(dynamic).toContain("http://127.0.0.1:3010");
    expect(dynamic).toContain("tls: { certResolver: letsencrypt }");
  });

  it("rate limits registration, credentials, import, export, and admin mutations", async () => {
    const dynamic = await read("docs/traefik.dynamic.example.yml");
    for (const router of [
      "admin-login",
      "admin-export",
      "admin-lookup",
      "public-registration",
      "admin-import",
      "admin-mutations",
    ]) {
      expect(dynamic).toMatch(
        new RegExp(`${router}:[\\s\\S]*?middlewares: \\[.+-limit\\]`),
      );
    }
  });
});
