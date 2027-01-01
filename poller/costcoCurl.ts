import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

type OnlineResponse = { status: number; headers: Headers; body: string; ms?: number; error?: string };

function responseHeaders(raw: string) {
  // Ignore interim HTTP responses, e.g. 103 Early Hints.
  const block =
    raw
      .split(/\r?\n\r?\n/)
      .filter((s) => /^HTTP\//i.test(s))
      .at(-1) || "";
  const status = Number(/^HTTP\/[\d.]+\s+(\d{3})/i.exec(block)?.[1] || 0);
  const headers = new Headers();
  for (const line of block.split(/\r?\n/)) {
    const match = /^(retry-after|x-kpsdk-r|location):[ \t]*(.*)$/i.exec(line);
    if (match) headers.append(match[1], match[2].trim());
  }
  return { status, headers };
}

// Only the single-item online endpoint uses curl. Do not inherit proxy variables,
// credentials or a user's curl configuration. Never log argv or curl's stderr.
export async function curlOnline(url: string, signal: AbortSignal): Promise<OnlineResponse> {
  const endpoint = new URL(url);
  if (endpoint.origin !== "https://www.costco.com" || endpoint.pathname !== "/AjaxSCInventoryUpdate")
    throw new Error("unexpected Costco online endpoint");
  const dir = await mkdtemp(join(tmpdir(), "rw-costco-"));
  try {
    const head = join(dir, "headers");
    const data = join(dir, "body");
    const args = ["-sS", "--max-time", "15", "-D", head, "-o", data, "-w", "%{http_code} %{time_total}", url];
    const result = await new Promise<{ stdout: string; error?: string }>((resolve) => {
      execFile(
        "/usr/bin/curl",
        args,
        {
          signal,
          timeout: 18000,
          encoding: "utf8",
          env: { HOME: dir, CURL_HOME: dir, LC_ALL: "C", NODE_ENV: "production" },
        },
        (err, stdout) => {
          let error: string | undefined;
          if (err) {
            if (err.code === 28 || err.killed) error = "timeout";
            else if (err.code === "ENOENT") error = "curl unavailable";
            else error = "curl failed";
          }
          resolve({ stdout, error });
        },
      );
    });
    // A transfer may time out after a 403/429 or a challenge has already arrived.
    const { headers, status } = responseHeaders(await readFile(head, "latin1").catch(() => ""));
    const meta = /^(\d{3}) (\d+(?:\.\d+)?)$/.exec(result.stdout.trim());
    const code = Number(meta?.[1] || 0);
    const response: OnlineResponse = {
      status: [401, 403, 429].includes(status) ? status : code || status,
      ms: meta ? Math.round(Number(meta[2]) * 1000) : undefined,
      headers,
      body: "",
      error: result.error,
    };
    if (!meta || !code || code !== status) response.error ||= "invalid curl response";
    const info = await stat(data).catch(() => null);
    if (!info) response.error ||= "missing curl body";
    else if (info.size > 4 * 1024 * 1024) response.error ||= "response too large";
    else
      response.body = await readFile(data, "utf8").catch(() => {
        response.error ||= "unreadable curl body";
        return "";
      });
    return response;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
