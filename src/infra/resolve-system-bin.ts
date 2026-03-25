import fs from "node:fs";
import path from "node:path";

// Unix directories where OS-managed or system-installed binaries live.
// User-writable or package-manager-managed directories are excluded so that
// attacker-planted binaries cannot shadow legitimate system executables.
const UNIX_BASE_TRUSTED_DIRS = [
  "/usr/bin",
  "/bin",
  "/usr/local/bin",
  "/usr/sbin",
  "/sbin",
] as const;

// Windows extensions to probe when searching for executables.
const WIN_PATHEXT = [".exe", ".cmd", ".bat", ".com"] as const;

const resolvedCache = new Map<string, string>();

function defaultIsExecutable(filePath: string): boolean {
  try {
    if (process.platform === "win32") {
      fs.accessSync(filePath, fs.constants.R_OK);
    } else {
      fs.accessSync(filePath, fs.constants.X_OK);
    }
    return true;
  } catch {
    return false;
  }
}

let isExecutableFn: (filePath: string) => boolean = defaultIsExecutable;

/**
 * Build the trusted-dir list for Windows. Only system-managed directories
 * are included; user-profile paths like %LOCALAPPDATA% are excluded.
 */
function buildWindowsTrustedDirs(): readonly string[] {
  const dirs: string[] = [];
  const systemRoot = process.env.SystemRoot ?? "C:\\Windows";
  dirs.push(path.win32.join(systemRoot, "System32"));
  dirs.push(path.win32.join(systemRoot, "SysWOW64"));

  const programFiles = process.env.ProgramFiles ?? "C:\\Program Files";
  const programFilesX86 = process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)";

  // OpenSSL common install locations on Windows.
  dirs.push(path.win32.join(programFiles, "OpenSSL-Win64", "bin"));
  dirs.push(path.win32.join(programFiles, "OpenSSL", "bin"));
  dirs.push(path.win32.join(programFilesX86, "OpenSSL", "bin"));

  // ffmpeg common install locations (choco, winget, manual).
  dirs.push(path.win32.join(programFiles, "ffmpeg", "bin"));

  return dirs;
}

/**
 * Build the trusted-dir list for Unix (macOS, Linux, etc.), extending
 * UNIX_BASE_TRUSTED_DIRS with platform/environment-specific paths.
 *
 * All paths added here must either be root-owned system directories or
 * Nix store paths (content-addressed and immutable).
 */
function buildUnixTrustedDirs(): readonly string[] {
  const dirs: string[] = [...UNIX_BASE_TRUSTED_DIRS];
  const platform = process.platform;

  if (platform === "darwin") {
    dirs.push("/opt/homebrew/bin");
  }

  // NixOS / Nix package manager: only trust profile paths under known
  // root-owned Nix prefixes. NIX_PROFILES is env input and could be
  // attacker-controlled, so arbitrary entries are rejected.
  const NIX_TRUSTED_PREFIXES = ["/nix/", "/run/current-system/"];
  if (process.env.NIX_PROFILES) {
    for (const profile of process.env.NIX_PROFILES.split(" ")) {
      const resolved = path.resolve(profile.trim());
      if (resolved && NIX_TRUSTED_PREFIXES.some((p) => resolved.startsWith(p))) {
        dirs.push(path.join(resolved, "bin"));
      }
    }
  }
  dirs.push("/run/current-system/sw/bin");
  dirs.push("/nix/var/nix/profiles/default/bin");

  if (platform === "linux") {
    dirs.push("/snap/bin");
  }

  return dirs;
}

let trustedDirs: readonly string[] | null = null;

function getTrustedDirs(): readonly string[] {
  if (!trustedDirs) {
    trustedDirs = process.platform === "win32" ? buildWindowsTrustedDirs() : buildUnixTrustedDirs();
  }
  return trustedDirs;
}

/**
 * Resolve a binary name to an absolute path by searching only trusted system
 * directories. Returns `null` when the binary is not found. Results are cached
 * for the lifetime of the process.
 *
 * This MUST be used instead of bare binary names in `execFile`/`spawn` calls
 * for internal infrastructure binaries (ffmpeg, ffprobe, openssl, etc.) to
 * prevent PATH-hijack attacks via user-writable directories.
 */
export function resolveSystemBin(
  name: string,
  opts?: { extraDirs?: readonly string[] },
): string | null {
  const hasExtra = (opts?.extraDirs?.length ?? 0) > 0;

  if (!hasExtra) {
    const cached = resolvedCache.get(name);
    if (cached !== undefined) {
      return cached;
    }
  }

  const dirs = [...getTrustedDirs(), ...(opts?.extraDirs ?? [])];
  const isWin = process.platform === "win32";
  const hasExt = isWin && path.win32.extname(name).length > 0;

  for (const dir of dirs) {
    if (isWin && !hasExt) {
      for (const ext of WIN_PATHEXT) {
        const candidate = path.win32.join(dir, name + ext);
        if (isExecutableFn(candidate)) {
          if (!hasExtra) {
            resolvedCache.set(name, candidate);
          }
          return candidate;
        }
      }
    } else {
      const candidate = path.join(dir, name);
      if (isExecutableFn(candidate)) {
        if (!hasExtra) {
          resolvedCache.set(name, candidate);
        }
        return candidate;
      }
    }
  }

  return null;
}

/** Visible for tests: the computed trusted directories. */
export function _getTrustedDirs(): readonly string[] {
  return getTrustedDirs();
}

/** Reset cache and optionally override the executable-check function (for tests). */
export function _resetResolveSystemBin(overrideIsExecutable?: (p: string) => boolean): void {
  resolvedCache.clear();
  trustedDirs = null;
  isExecutableFn = overrideIsExecutable ?? defaultIsExecutable;
}
