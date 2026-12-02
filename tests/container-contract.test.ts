// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { execFile, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);

function readRepoFile(relativePath: string): string {
  return readFileSync(path.join(repoRoot, relativePath), "utf8");
}

describe("frontend container source contract", () => {
  it("retains the declarative health recommendation and configures the same probe for OCI", () => {
    expect(readRepoFile("Containerfile")).toMatch(
      /HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \\\n {4}CMD \/usr\/local\/bin\/secpal-health-live/u
    );
    expect(readRepoFile("scripts/container-smoke.sh")).toContain(
      "--health-cmd /usr/local/bin/secpal-health-live"
    );
  });

  it.each(["node", "npm", "absent"])(
    "enforces runtime build-tool absence for %s",
    (present) => {
      const smoke = readRepoFile("scripts/container-smoke.sh");
      const start = smoke.indexOf("--entrypoint /bin/sh");
      const block = smoke.slice(smoke.indexOf("-c '\n", start) + 5);
      const probe = block.slice(0, block.indexOf("  for path in"));
      const result = spawnSync(
        "sh",
        [
          "-c",
          'command() { [ "$2" = "$PRESENT" ]; };\n' + probe + "\nexit 0\n",
        ],
        { encoding: "utf8", env: { ...process.env, PRESENT: present } }
      );
      expect(result.status).toBe(present === "absent" ? 0 : 1);
    }
  );

  it.each([
    [200, '{"status":"ok"}', true],
    [200, '{"status":"unhealthy"}', false],
    [302, '{"status":"ok"}', false],
    [503, '{"status":"ok"}', false],
  ])(
    "uses bounded localhost liveness for HTTP %i and body %s",
    async (status, body, healthy) => {
      const probe = readRepoFile("docker/health-live.sh");
      expect(probe).toContain(
        "curl --disable --fail --silent --show-error --noproxy '*'"
      );
      expect(probe).toContain("--connect-timeout 2 --max-time 3");
      expect(probe).toContain("http://127.0.0.1:8080/health/live");
      const server = createServer((request, response) => {
        expect(request.url).toBe("/health/live");
        response.writeHead(status, { "Content-Type": "application/json" });
        response.end(body);
      });
      await new Promise<void>((resolve) =>
        server.listen(0, "127.0.0.1", resolve)
      );
      const address = server.address();
      expect(address && typeof address !== "string").toBe(true);
      const port = (address as { port: number }).port;
      try {
        const result = await promisify(execFile)(
          "sh",
          ["-c", probe.replace("127.0.0.1:8080", `127.0.0.1:${port}`)],
          {
            env: {
              ...process.env,
              http_proxy: "http://127.0.0.1:1",
              ALL_PROXY: "http://127.0.0.1:1",
            },
            timeout: 5000,
          }
        ).then(
          () => true,
          () => false
        );
        expect(result).toBe(healthy);
      } finally {
        await new Promise<void>((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve()))
        );
      }
    }
  );

  it("keeps source-imported test helpers inside the container build context", () => {
    const dockerignore = readRepoFile(".containerignore");
    const authContextTest = readRepoFile("src/contexts/AuthContext.test.tsx");
    const useAuthTest = readRepoFile("src/hooks/useAuth.test.ts");

    expect(dockerignore).toMatch(/^tests$/mu);
    expect(authContextTest).toContain('from "../testUtils/serializedWebLocks"');
    expect(useAuthTest).toContain('from "../testUtils/serializedWebLocks"');
  });

  it("pins versioned Node build and Alpine runtime images by digest", () => {
    const dockerfile = readRepoFile("Containerfile");

    expect(dockerfile).toMatch(
      /^FROM docker\.io\/library\/node:\d+\.\d+\.\d+-bookworm-slim@sha256:[a-f0-9]{64} AS build$/mu
    );
    expect(dockerfile).toMatch(
      /^FROM docker\.io\/nginx\/nginx-unprivileged:\d+\.\d+\.\d+-alpine\d+\.\d+-slim@sha256:[a-f0-9]{64} AS runtime$/mu
    );
    expect(dockerfile).toContain(
      "COPY package.json package-lock.json .npmrc ./"
    );
    expect(dockerfile).toContain("RUN npm run build:web");
    expect(dockerfile).toMatch(
      /RUN find \/usr\/share\/nginx\/html \/usr\/share\/licenses\/secpal-frontend[^]*-type f -exec chmod 0444[^]*&& chmod 0444[^]*&& chmod 0555 \/etc\/nginx\/snippets \/usr\/local\/bin\/secpal-entrypoint/u
    );
    expect(dockerfile).toContain(
      "chmod 0555 /etc/nginx/snippets /usr/local/bin/secpal-entrypoint"
    );
    expect(dockerfile).toContain("USER 101:101");
    expect(dockerfile).toContain("EXPOSE 8080");
  });

  it("installs signed stable APK inputs with minimum OpenSSL and BusyBox revisions", () => {
    const containerfile = readRepoFile("Containerfile");
    const runtime = containerfile.split(/FROM \S+ AS runtime/u)[1];
    const alpineRelease = /-alpine(?<release>\d+\.\d+)-slim@/u.exec(
      containerfile
    )?.groups?.release;
    expect(alpineRelease).toBeDefined();
    expect(runtime).toContain("> /etc/apk/repositories");
    expect(runtime).toContain(
      `https://dl-cdn.alpinelinux.org/alpine/v${alpineRelease}/main`
    );
    expect(runtime).toMatch(
      /apk add --no-cache zlib=\d+(?:\.\d+)*-r\d+ curl=\d+(?:\.\d+)*-r\d+(?:\s|$)/u
    );
    const apkPackages = /apk add --no-cache (?<packages>[^&\n]+)/u.exec(
      runtime.replaceAll("\\\n", " ")
    )?.groups?.packages;
    expect(apkPackages?.trim().split(/\s+/u)).toEqual(
      expect.arrayContaining([
        "'libssl3>=3.5.10-r0'",
        "'busybox>=1.37.0-r32'",
        "'busybox-binsh>=1.37.0-r32'",
        "'ssl_client>=1.37.0-r32'",
      ])
    );
    expect(apkPackages).not.toMatch(/\b(?:libcrypto3|libssl3)=/u);
    expect(runtime).not.toContain("secpal-apk-inventory");
    expect(runtime.indexOf("USER root")).toBeLessThan(runtime.indexOf("apk "));
    expect(runtime.indexOf("apk ")).toBeLessThan(
      runtime.indexOf("USER 101:101")
    );
    expect(runtime).not.toMatch(
      /--allow-untrusted|--no-check-certificate|--keys-dir|apk\s+upgrade|\/(?:edge|testing)\//u
    );
  });

  it("keeps curl above the CVE-2026-92392 security floor", () => {
    const runtime =
      readRepoFile("Containerfile").split(/FROM \S+ AS runtime/u)[1] ?? "";
    const version = /curl=(\d+)\.(\d+)\.\d+-r\d+/u.exec(runtime);
    const major = Number(version?.[1]);
    const minor = Number(version?.[2]);
    expect(major > 8 || (major === 8 && minor >= 23)).toBe(true);
  });

  it("keeps Nginx a read-only static server without CSP or edge behavior", () => {
    const securityHeaders = readRepoFile("docker/security-headers.conf");
    const nginxConfig = `${readRepoFile("docker/nginx.conf")}\n${readRepoFile(
      "docker/default.conf"
    )}\n${securityHeaders}`;

    expect(nginxConfig).toContain("listen 8080;");
    expect(nginxConfig).toContain("listen [::]:8080;");
    expect(nginxConfig).toContain("server_name _;");
    expect(nginxConfig).toContain("/tmp/secpal-runtime/runtime-config.js");
    expect(nginxConfig).toContain("location = /health/live");
    expect(nginxConfig).toContain("try_files $uri $uri/ /index.html;");
    expect(nginxConfig).toMatch(
      /location ~\* \\\.md\$[^}]*default_type text\/markdown;/u
    );
    expect(nginxConfig).not.toMatch(
      /proxy_pass|fastcgi_pass|ssi\s+on|sub_filter|Content-Security-Policy|Strict-Transport-Security|ssl_certificate|listen\s+(?:80|443)\b/iu
    );
    expect(securityHeaders).toContain("X-Content-Type-Options");
    expect(securityHeaders).toContain("Referrer-Policy");
    expect(securityHeaders).toContain("X-Frame-Options");
    expect(securityHeaders).toContain("Permissions-Policy");

    for (const directive of [
      "pid",
      "client_body_temp_path",
      "proxy_temp_path",
      "fastcgi_temp_path",
      "uwsgi_temp_path",
      "scgi_temp_path",
    ]) {
      expect(nginxConfig).toMatch(new RegExp(`${directive}\\s+/tmp/`, "u"));
    }
  });

  it("validates and atomically writes only the runtime API origin", () => {
    const entrypoint = readRepoFile("docker/secpal-entrypoint.sh");

    expect(entrypoint).toContain("set -eu");
    expect(entrypoint).toContain("umask 077");
    expect(entrypoint).toContain("SECPAL_API_URL");
    expect(entrypoint).toContain("/tmp/secpal-runtime");
    expect(entrypoint).toContain("ensure_private_directory");
    expect(entrypoint).toContain("mv");
    expect(entrypoint).toContain('exec "$@"');
    expect(entrypoint).not.toMatch(/\beval\b|\bsource\b|envsubst|sed\b/u);
  });

  it("runs the real hardened image contract and container browser in CI", () => {
    const packageJson = readRepoFile("package.json");
    const browserTest = readRepoFile("tests/e2e/container.spec.ts");
    const browserRunner = readRepoFile("scripts/container-browser.sh");
    const browserConfig = readRepoFile("playwright.container.config.ts");
    const smokeTest = readRepoFile("scripts/container-smoke.sh");
    const workflow = readRepoFile(".github/workflows/frontend-container.yml");

    expect(packageJson).toContain('"test:container"');
    expect(packageJson).toContain(
      '"test:e2e:container": "bash ./scripts/container-browser.sh"'
    );
    expect(browserRunner).toContain(
      "secpal.dev/test-role=frontend-container-browser"
    );
    expect(browserRunner).toContain("podman rm --force");
    expect(browserRunner).toContain("--publish 127.0.0.1::8080");
    expect(browserRunner).toContain("SECPAL_CONTAINER_BASE_URL");
    expect(browserRunner).toContain("container-test-image-tag.mjs");
    expect(browserRunner).toMatch(
      /SECPAL_CONTAINER_SKIP_BUILD[^]*buildah build[^]*elif ! podman image inspect/u
    );
    expect(smokeTest).toContain("container-test-image-tag.mjs");
    expect(smokeTest).toContain('"https://localhost"');
    expect(smokeTest).toContain('"https://127.0.0.1"');
    expect(smokeTest).toContain('"https://[::1]"');
    expect(browserConfig).toContain("process.env.SECPAL_CONTAINER_BASE_URL");
    expect(browserTest).toContain("process.env.SECPAL_CONTAINER_BASE_URL");
    expect(browserTest).toContain('page.on("request"');
    expect(browserTest).toContain('["fetch", "xhr"]');
    expect(browserTest).toContain("new URL(requestUrl).origin");
    expect(smokeTest).toContain("--read-only");
    expect(smokeTest).toContain("--cap-drop=ALL");
    expect(smokeTest).toContain("no-new-privileges:true");
    expect(smokeTest).toContain("Nginx snippets directory mode is not 0555");
    expect(smokeTest).toContain(
      "Nginx security headers are not readable by the runtime user"
    );
    expect(smokeTest).toMatch(
      /podman restart "\$CONTAINER_A"[^]*PORT_A=\$\(container_port "\$CONTAINER_A"\)[^]*wait_for_live "\$CONTAINER_A" "\$PORT_A"/u
    );
    expect(smokeTest).toContain("source maps");
    expect(smokeTest).toContain("SECPAL_API_URL");
    expect(workflow).toContain("name: Frontend Container");
    expect(workflow).toContain("name: Container Contract");
    expect(workflow).toContain("contents: read");
    expect(workflow).not.toMatch(
      /packages:\s*write|id-token:\s*write|docker\s+push|buildx\s+--push/iu
    );
  });

  it.each(["scripts/container-smoke.sh", "scripts/container-browser.sh"])(
    "%s reports the rejected container platform",
    (script) => {
      const unsupportedPlatform = "linux/riscv64";
      const result = spawnSync("bash", [script], {
        cwd: repoRoot,
        encoding: "utf8",
        env: {
          ...process.env,
          SECPAL_CONTAINER_PLATFORM: unsupportedPlatform,
        },
      });

      expect(result.error).toBeUndefined();
      expect(result.status).toBe(1);
      expect(result.stderr).toContain(
        `ERROR: unsupported container platform: ${unsupportedPlatform}`
      );
    }
  );

  it("validates the smoke platform before allocating temporary resources", () => {
    const temporaryRoot = mkdtempSync(
      path.join(tmpdir(), "secpal-invalid-platform-")
    );

    try {
      const result = spawnSync("bash", ["scripts/container-smoke.sh"], {
        cwd: repoRoot,
        encoding: "utf8",
        env: {
          ...process.env,
          SECPAL_CONTAINER_PLATFORM: "linux/riscv64",
          TMPDIR: temporaryRoot,
        },
      });

      expect(result.status).toBe(1);
      expect(readdirSync(temporaryRoot)).toEqual([]);
    } finally {
      rmSync(temporaryRoot, { recursive: true, force: true });
    }
  });
});
