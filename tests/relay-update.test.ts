/**
 * The relay's and the fast lane's update.sh (infra/linode/data-host.sh, infra/linode/fast-update.sh): a release that
 * leaves the dependencies alone restarts without npm ci, and an install runs at the lowest CPU weight. Both hosts
 * share CPU per systemd unit with the main cluster's processes, so nice never kept npm ci from slowing them
 * (2026-11-22, same fix as the main site's update.sh).
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const dataHost = read("infra/linode/data-host.sh");
const relayScript = dataHost.slice(dataHost.indexOf("cat > /opt/restockwire/update.sh <<'SH'"), dataHost.indexOf("chmod 755 /opt/restockwire/update.sh"));
const fastScript = read("infra/linode/fast-update.sh");
const functionsOf = (script: string) => script.slice(script.indexOf("background() {"), script.indexOf('install "${1:-origin/main}"'));

let app: string;
beforeEach(() => {
  app = mkdtempSync(path.join(tmpdir(), "rw-update-"));
  mkdirSync(path.join(app, "node_modules"));
});
afterEach(() => rmSync(app, { recursive: true, force: true }));

/** Runs install() with every host command stubbed; returns what it would have run. */
function release(script: string, unit: string, lock: string, failInstall = false): { ok: boolean; calls: string } {
  const log = path.join(app, "calls");
  writeFileSync(log, "");
  const sh = `set -euo pipefail
APP='${app}'; OWNER=someone; UNIT='${unit}'
${functionsOf(script).replaceAll("/usr/local/bin/node -v", "echo v24")}
git() { if [ "$1" = rev-parse ]; then echo pkg; echo '${lock}'; fi; }
systemd-run() {
  echo "run $*" >> '${log}'
  case "$*" in *"npm ci"*) rm -f "$APP/node_modules/.poller-deps"; ${failInstall ? "return 1" : "return 0"};; esac
}
systemctl() { echo "systemctl $*" >> '${log}'; }
install HEAD
`;
  let ok = true;
  try { execFileSync("bash", ["-c", sh], { stdio: "pipe" }); } catch { ok = false; }
  return { ok, calls: readFileSync(log, "utf8") };
}

for (const [name, script, unit] of [["relay (data-host.sh)", relayScript, "restockwire-relay"], ["fast lane (fast-update.sh)", fastScript, "restockwire-fast"]] as const) {
  describe(`${name} install()`, () => {
    it("installs the first time, at the lowest CPU weight, then restarts", () => {
      const r = release(script, unit, "lock-a");
      expect(r.ok).toBe(true);
      expect(r.calls).toMatch(/CPUWeight=1 .*npm ci/);
      expect(r.calls.trim().split("\n").at(-1)).toBe(`systemctl restart ${unit}`);
    });
    it("skips npm when the dependencies did not change, and still restarts", () => {
      release(script, unit, "lock-a");
      const r = release(script, unit, "lock-a");
      expect(r.ok).toBe(true);
      expect(r.calls).not.toMatch(/npm/);
      expect(r.calls).toMatch(new RegExp(`systemctl restart ${unit}`));
    });
    it("installs again when the lockfile changed", () => {
      release(script, unit, "lock-a");
      expect(release(script, unit, "lock-b").calls).toMatch(/npm ci/);
    });
    it("a failed install neither restarts nor counts as installed", () => {
      release(script, unit, "lock-a");
      const failed = release(script, unit, "lock-b", true);
      expect(failed.ok).toBe(false);
      expect(failed.calls).not.toMatch(/systemctl restart/);
      expect(release(script, unit, "lock-a").calls).toMatch(/npm ci/);
    });
    it("never runs npm under plain nice any more", () => {
      expect(script).not.toMatch(/nice -n \d+ \/usr\/local\/bin\/npm/);
    });
  });
}
