import { beforeEach, describe, expect, it, vi } from "vitest";

const loadConfig = vi.fn();
const applyPluginAutoEnable = vi.fn();
const resolveDefaultAgentId = vi.fn();
const resolveAgentWorkspaceDir = vi.fn();
const loadOpenClawPlugins = vi.fn();
const getActivePluginRegistry = vi.fn();

vi.mock("../config/config.js", () => ({ loadConfig }));
vi.mock("../config/plugin-auto-enable.js", () => ({ applyPluginAutoEnable }));
vi.mock("../agents/agent-scope.js", () => ({
  resolveDefaultAgentId,
  resolveAgentWorkspaceDir,
}));
vi.mock("../plugins/loader.js", () => ({ loadOpenClawPlugins }));
vi.mock("../plugins/runtime.js", () => ({ getActivePluginRegistry }));
vi.mock("../logging.js", () => ({
  createSubsystemLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  }),
}));

describe("ensurePluginRegistryLoaded", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    getActivePluginRegistry.mockReturnValue({
      plugins: [],
      channels: [],
      tools: [],
    });
  });

  it("loads plugins from the auto-enabled config snapshot", async () => {
    const baseConfig = {
      channels: {
        slack: {
          botToken: "xoxb-test",
          appToken: "xapp-test",
        },
      },
    };
    const autoEnabledConfig = {
      ...baseConfig,
      plugins: {
        entries: {
          slack: {
            enabled: true,
          },
        },
      },
    };

    loadConfig.mockReturnValue(baseConfig);
    applyPluginAutoEnable.mockReturnValue({ config: autoEnabledConfig, changes: [] });
    resolveDefaultAgentId.mockReturnValue("main");
    resolveAgentWorkspaceDir.mockReturnValue("/tmp/workspace");

    const { ensurePluginRegistryLoaded } = await import("./plugin-registry.js");
    ensurePluginRegistryLoaded();

    expect(applyPluginAutoEnable).toHaveBeenCalledWith({
      config: baseConfig,
      env: process.env,
    });
    expect(resolveDefaultAgentId).toHaveBeenCalledWith(autoEnabledConfig);
    expect(resolveAgentWorkspaceDir).toHaveBeenCalledWith(autoEnabledConfig, "main");
    expect(loadOpenClawPlugins).toHaveBeenCalledWith(
      expect.objectContaining({
        config: autoEnabledConfig,
        workspaceDir: "/tmp/workspace",
      }),
    );
  });
});
