import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../..", import.meta.url));

async function read(path: string) {
  return readFile(new URL(path, `file://${root}/`), "utf8");
}

describe("Phase 10 Traefik contract", () => {
  it("pins the ARM64 image and uses a file provider without Docker exposure", async () => {
    const [compose, staticConfig] = await Promise.all([
      read("docs/traefik.compose.example.yml"),
      read("docs/traefik.static.example.yml"),
    ]);
    expect(compose).toContain(
      "traefik@sha256:1274bacf6552cf123ee4fab97d5ce64d54f2e57c91d8c8c0e87904c4a6ea2144",
    );
    expect(compose).toContain("network_mode: host");
    expect(compose).not.toContain("docker.sock");
    expect(staticConfig).toContain("directory: /etc/traefik/dynamic");
    expect(staticConfig).toContain('address: "127.0.0.1:8082"');
    expect(staticConfig).toContain("ClientUsername: drop");
  });

  it("keeps development auth on every development rate-limit router only", async () => {
    const dynamic = await read("docs/traefik.dynamic.example.yml");
    expect(dynamic).toContain("realm: OVK development");
    expect(dynamic).toContain("removeHeader: true");
    for (const router of [
      "admin-login",
      "admin-create",
      "export",
      "exact-lookup",
      "public-registration",
      "import",
    ]) {
      expect(dynamic).toMatch(
        new RegExp(
          `ovk-dev-${router}:[\\s\\S]*?middlewares: \\[ovk-dev-basic-auth, ovk-`,
        ),
      );
    }
    const productionRouterBlocks =
      dynamic.match(/^    ovk-prod(?:-[\w-]+)?:\n(?: {6}.*\n)*/gm) ?? [];
    expect(productionRouterBlocks).not.toHaveLength(0);
    for (const block of productionRouterBlocks) {
      expect(block).not.toContain("ovk-dev-basic-auth");
    }
  });

  it("routes every sensitive endpoint through an independent limiter on both hosts", async () => {
    const dynamic = await read("docs/traefik.dynamic.example.yml");
    const routers = [
      "admin-login",
      "admin-create",
      "export",
      "exact-lookup",
      "public-registration",
      "import",
    ];
    for (const router of routers) {
      expect(dynamic).toMatch(
        new RegExp(
          `ovk-dev-${router}:[\\s\\S]*?middlewares: \\[ovk-dev-basic-auth, ovk-dev-${router}-ratelimit\\]`,
        ),
      );
      expect(dynamic).toMatch(
        new RegExp(
          `ovk-prod-${router}:[\\s\\S]*?middlewares: \\[ovk-prod-${router}-ratelimit\\]`,
        ),
      );
    }
  });
});
