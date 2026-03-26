import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SCRIPT = path.join(process.cwd(), "scripts", "shell-helpers", "clawdock-helpers.sh");
const BASH_BIN = process.platform === "win32" ? "bash" : "/bin/bash";
const BASH_PREFIX_ARGS = process.platform === "win32" ? [] : ["--noprofile", "--norc"];
const BASE_PATH = process.env.PATH ?? "/usr/bin:/bin";
const ANSI_ESCAPE_PATTERN = new RegExp(String.raw`\u001b\[[0-9;]*m`, "g");

type RunResult = {
  ok: boolean;
  stdout: string;
  stderr: string;
};

/**
 * Removes ANSI escape sequences so assertions can target the readable guidance text.
 */
function stripAnsi(value: string): string {
  return value.replace(ANSI_ESCAPE_PATTERN, "");
}

/**
 * Runs `clawdock-devices` inside a clean Bash subprocess with mocked Docker helpers.
 *
 * Params:
 * - output: The simulated `devices list` command output captured by the helper.
 * - exitCode: The simulated exit status returned by `_clawdock_compose`.
 */
function runClawdockDevices(output: string, exitCode: number): RunResult {
  const script = `
source "${SCRIPT}"
_clawdock_ensure_dir() { return 0; }
_clawdock_filter_warnings() { cat; }
_cmd() { printf "%s" "$1"; }
_clawdock_compose() {
  printf "%s\\n" "$MOCK_OUTPUT"
  return "$MOCK_EXIT_CODE"
}
clawdock-devices
`;

  try {
    const stdout = execFileSync(BASH_BIN, [...BASH_PREFIX_ARGS, "-c", script], {
      encoding: "utf8",
      env: {
        ...process.env,
        LANG: process.env.LANG ?? "C",
        PATH: BASE_PATH,
        MOCK_OUTPUT: output,
        MOCK_EXIT_CODE: String(exitCode),
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { ok: true, stdout, stderr: "" };
  } catch (error) {
    const execError = error as {
      stdout?: string | Buffer;
      stderr?: string | Buffer;
    };
    return {
      ok: false,
      stdout:
        typeof execError.stdout === "string"
          ? execError.stdout
          : (execError.stdout?.toString("utf8") ?? ""),
      stderr:
        typeof execError.stderr === "string"
          ? execError.stderr
          : (execError.stderr?.toString("utf8") ?? ""),
    };
  }
}

describe("scripts/shell-helpers/clawdock-helpers.sh", () => {
  it("prioritizes clawdock-fix-token guidance for token mismatch failures", () => {
    const result = runClawdockDevices("TOKEN MISMATCH while listing devices", 1);
    const stdout = stripAnsi(result.stdout);

    expect(result.ok).toBe(false);
    expect(stdout).toContain("Run: clawdock-fix-token");
    expect(stdout).toContain("Retry: clawdock-devices");
    expect(stdout).not.toContain("Verify token is set: clawdock-token");
  });

  it("falls back to the generic token guidance for other failures", () => {
    const result = runClawdockDevices("permission denied", 1);
    const stdout = stripAnsi(result.stdout);

    expect(result.ok).toBe(false);
    expect(stdout).toContain("Verify token is set: clawdock-token");
    expect(stdout).not.toContain("Run: clawdock-fix-token");
  });
});
