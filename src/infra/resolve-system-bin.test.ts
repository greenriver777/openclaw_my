import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { _getTrustedDirs, _resetResolveSystemBin, resolveSystemBin } from "./resolve-system-bin.js";

let executables: Set<string>;

beforeEach(() => {
  executables = new Set<string>();
  _resetResolveSystemBin((p: string) => executables.has(path.resolve(p)));
});

afterEach(() => {
  _resetResolveSystemBin();
});

describe("resolveSystemBin", () => {
  it("resolves a binary found in /usr/bin", () => {
    executables.add("/usr/bin/ffmpeg");
    expect(resolveSystemBin("ffmpeg")).toBe("/usr/bin/ffmpeg");
  });

  it("does NOT resolve a binary found in /usr/local/bin by default", () => {
    executables.add("/usr/local/bin/openssl");
    expect(resolveSystemBin("openssl")).toBeNull();
  });

  it("does NOT resolve a binary found in /opt/homebrew/bin by default", () => {
    executables.add("/opt/homebrew/bin/ffmpeg");
    expect(resolveSystemBin("ffmpeg")).toBeNull();
  });

  it("returns null when binary is not in any trusted directory", () => {
    expect(resolveSystemBin("nonexistent")).toBeNull();
  });

  it("does NOT resolve a binary from a user-writable directory like ~/.local/bin", () => {
    executables.add("/home/testuser/.local/bin/ffmpeg");
    expect(resolveSystemBin("ffmpeg")).toBeNull();
  });

  it("prefers /usr/bin over /usr/local/bin (first match wins)", () => {
    executables.add("/usr/bin/openssl");
    executables.add("/usr/local/bin/openssl");
    expect(resolveSystemBin("openssl")).toBe("/usr/bin/openssl");
  });

  it("caches results across calls", () => {
    executables.add("/usr/bin/ffmpeg");
    expect(resolveSystemBin("ffmpeg")).toBe("/usr/bin/ffmpeg");

    executables.delete("/usr/bin/ffmpeg");
    expect(resolveSystemBin("ffmpeg")).toBe("/usr/bin/ffmpeg");
  });

  it("supports extraDirs for caller-specific paths", () => {
    const customDir = "/custom/system/bin";
    executables.add(`${customDir}/mytool`);
    expect(resolveSystemBin("mytool", { extraDirs: [customDir] })).toBe(`${customDir}/mytool`);
  });

  it("extraDirs results do not poison the cache for callers without extraDirs", () => {
    const untrustedDir = "/home/user/.local/bin";
    executables.add(`${untrustedDir}/ffmpeg`);

    expect(resolveSystemBin("ffmpeg", { extraDirs: [untrustedDir] })).toBe(
      `${untrustedDir}/ffmpeg`,
    );
    expect(resolveSystemBin("ffmpeg")).toBeNull();
  });
});

describe("trusted directory list", () => {
  it("never includes user-writable home directories", () => {
    const dirs = _getTrustedDirs();
    for (const dir of dirs) {
      expect(dir, `${dir} should not be user-writable`).not.toMatch(/\.(local|bun|yarn)/);
      expect(dir, `${dir} should not be a pnpm dir`).not.toContain("pnpm");
    }
  });

  if (process.platform !== "win32") {
    it("includes base Unix system directories only", () => {
      const dirs = _getTrustedDirs();
      expect(dirs).toContain("/usr/bin");
      expect(dirs).toContain("/bin");
      expect(dirs).toContain("/usr/sbin");
      expect(dirs).toContain("/sbin");
      expect(dirs).not.toContain("/usr/local/bin");
    });

    it("includes default Nix profile paths", () => {
      const dirs = _getTrustedDirs();
      expect(dirs).toContain("/run/current-system/sw/bin");
      expect(dirs).toContain("/nix/var/nix/profiles/default/bin");
    });

    it("includes NIX_PROFILES entries only when they are direct store paths", () => {
      const saved = process.env.NIX_PROFILES;
      try {
        process.env.NIX_PROFILES = "/nix/store/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-ffmpeg-7.1";
        _resetResolveSystemBin((p: string) => executables.has(path.resolve(p)));
        const dirs = _getTrustedDirs();
        expect(dirs).toContain("/nix/store/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-ffmpeg-7.1/bin");
      } finally {
        if (saved === undefined) {
          delete process.env.NIX_PROFILES;
        } else {
          process.env.NIX_PROFILES = saved;
        }
        _resetResolveSystemBin();
      }
    });

    it("rejects mutable or non-store NIX_PROFILES entries", () => {
      const saved = process.env.NIX_PROFILES;
      try {
        process.env.NIX_PROFILES =
          "/tmp/evil /home/user/.nix-profile /nix/var/nix/profiles/per-user/alice/profile /nix/var/nix/profiles/default";
        _resetResolveSystemBin((p: string) => executables.has(path.resolve(p)));
        const dirs = _getTrustedDirs();
        expect(dirs).not.toContain("/tmp/evil/bin");
        expect(dirs).not.toContain("/home/user/.nix-profile/bin");
        expect(dirs).not.toContain("/nix/var/nix/profiles/per-user/alice/profile/bin");
        expect(dirs).toContain("/nix/var/nix/profiles/default/bin");
      } finally {
        if (saved === undefined) {
          delete process.env.NIX_PROFILES;
        } else {
          process.env.NIX_PROFILES = saved;
        }
        _resetResolveSystemBin();
      }
    });
  }

  if (process.platform === "darwin") {
    it("does not include /opt/homebrew/bin on macOS", () => {
      expect(_getTrustedDirs()).not.toContain("/opt/homebrew/bin");
    });
  }

  if (process.platform === "linux") {
    it("includes /snap/bin on Linux", () => {
      expect(_getTrustedDirs()).toContain("/snap/bin");
    });
  }

  if (process.platform === "win32") {
    it("includes Windows system directories", () => {
      const dirs = _getTrustedDirs();
      const systemRoot = process.env.SystemRoot ?? "C:\\Windows";
      expect(dirs).toContain(path.win32.join(systemRoot, "System32"));
    });

    it("includes Program Files OpenSSL and ffmpeg paths", () => {
      const dirs = _getTrustedDirs();
      const programFiles = process.env.ProgramFiles ?? "C:\\Program Files";
      expect(dirs).toContain(path.win32.join(programFiles, "OpenSSL-Win64", "bin"));
      expect(dirs).toContain(path.win32.join(programFiles, "ffmpeg", "bin"));
    });

    it("does not include Unix paths on Windows", () => {
      const dirs = _getTrustedDirs();
      expect(dirs).not.toContain("/usr/bin");
      expect(dirs).not.toContain("/bin");
    });
  }
});
