import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OpenClawConfig } from "../../config/config.js";
import type { SessionEntry } from "../../config/sessions.js";
import type { SessionBindingRecord } from "../../infra/outbound/session-binding-service.js";

const hoisted = vi.hoisted(() => {
  const getThreadBindingManagerMock = vi.fn();
  const setThreadBindingIdleTimeoutBySessionKeyMock = vi.fn();
  const setThreadBindingMaxAgeBySessionKeyMock = vi.fn();
  const setMatrixThreadBindingIdleTimeoutBySessionKeyMock = vi.fn();
  const setMatrixThreadBindingMaxAgeBySessionKeyMock = vi.fn();
  const setTelegramThreadBindingIdleTimeoutBySessionKeyMock = vi.fn();
  const setTelegramThreadBindingMaxAgeBySessionKeyMock = vi.fn();
  const sessionBindingResolveByConversationMock = vi.fn();
  const archiveSessionTranscriptsMock = vi.fn();
  const readSessionPreviewItemsFromTranscriptMock = vi.fn();
  return {
    getThreadBindingManagerMock,
    setThreadBindingIdleTimeoutBySessionKeyMock,
    setThreadBindingMaxAgeBySessionKeyMock,
    setMatrixThreadBindingIdleTimeoutBySessionKeyMock,
    setMatrixThreadBindingMaxAgeBySessionKeyMock,
    setTelegramThreadBindingIdleTimeoutBySessionKeyMock,
    setTelegramThreadBindingMaxAgeBySessionKeyMock,
    sessionBindingResolveByConversationMock,
    archiveSessionTranscriptsMock,
    readSessionPreviewItemsFromTranscriptMock,
  };
});

vi.mock("../../plugins/runtime/index.js", async () => {
  const discordThreadBindings = await vi.importActual<
    typeof import("../../../extensions/discord/src/monitor/thread-bindings.js")
  >("../../../extensions/discord/src/monitor/thread-bindings.js");
  return {
    createPluginRuntime: () => ({
      channel: {
        discord: {
          threadBindings: {
            getManager: hoisted.getThreadBindingManagerMock,
            resolveIdleTimeoutMs: discordThreadBindings.resolveThreadBindingIdleTimeoutMs,
            resolveInactivityExpiresAt:
              discordThreadBindings.resolveThreadBindingInactivityExpiresAt,
            resolveMaxAgeMs: discordThreadBindings.resolveThreadBindingMaxAgeMs,
            resolveMaxAgeExpiresAt: discordThreadBindings.resolveThreadBindingMaxAgeExpiresAt,
            setIdleTimeoutBySessionKey: hoisted.setThreadBindingIdleTimeoutBySessionKeyMock,
            setMaxAgeBySessionKey: hoisted.setThreadBindingMaxAgeBySessionKeyMock,
            unbindBySessionKey: vi.fn(),
          },
        },
        telegram: {
          threadBindings: {
            setIdleTimeoutBySessionKey: hoisted.setTelegramThreadBindingIdleTimeoutBySessionKeyMock,
            setMaxAgeBySessionKey: hoisted.setTelegramThreadBindingMaxAgeBySessionKeyMock,
          },
        },
        matrix: {
          threadBindings: {
            setIdleTimeoutBySessionKey: hoisted.setMatrixThreadBindingIdleTimeoutBySessionKeyMock,
            setMaxAgeBySessionKey: hoisted.setMatrixThreadBindingMaxAgeBySessionKeyMock,
          },
        },
      },
    }),
  };
});

vi.mock("../../infra/outbound/session-binding-service.js", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../infra/outbound/session-binding-service.js")>();
  return {
    ...actual,
    getSessionBindingService: () => ({
      bind: vi.fn(),
      getCapabilities: vi.fn(),
      listBySession: vi.fn(),
      resolveByConversation: (ref: unknown) => hoisted.sessionBindingResolveByConversationMock(ref),
      touch: vi.fn(),
      unbind: vi.fn(),
    }),
  };
});

vi.mock("../../gateway/session-utils.fs.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../gateway/session-utils.fs.js")>();
  return {
    ...actual,
    archiveSessionTranscripts: (opts: unknown) => hoisted.archiveSessionTranscriptsMock(opts),
    readSessionPreviewItemsFromTranscript: (...args: unknown[]) =>
      hoisted.readSessionPreviewItemsFromTranscriptMock(...args),
  };
});

const { handleSessionCommand, handleSessionsListCommand } = await import("./commands-session.js");
const { buildCommandTestParams } = await import("./commands.test-harness.js");

const baseCfg = {
  session: { mainKey: "main", scope: "per-sender" },
} satisfies OpenClawConfig;

type FakeBinding = {
  accountId: string;
  channelId: string;
  threadId: string;
  targetKind: "subagent" | "acp";
  targetSessionKey: string;
  agentId: string;
  boundBy: string;
  boundAt: number;
  lastActivityAt: number;
  idleTimeoutMs?: number;
  maxAgeMs?: number;
};

function createDiscordCommandParams(commandBody: string, overrides?: Record<string, unknown>) {
  return buildCommandTestParams(commandBody, baseCfg, {
    Provider: "discord",
    Surface: "discord",
    OriginatingChannel: "discord",
    OriginatingTo: "channel:thread-1",
    AccountId: "default",
    MessageThreadId: "thread-1",
    ...overrides,
  });
}

function createTelegramCommandParams(commandBody: string, overrides?: Record<string, unknown>) {
  return buildCommandTestParams(commandBody, baseCfg, {
    Provider: "telegram",
    Surface: "telegram",
    OriginatingChannel: "telegram",
    OriginatingTo: "-100200300:topic:77",
    AccountId: "default",
    MessageThreadId: "77",
    ...overrides,
  });
}

function createMatrixThreadCommandParams(commandBody: string, overrides?: Record<string, unknown>) {
  return buildCommandTestParams(commandBody, baseCfg, {
    Provider: "matrix",
    Surface: "matrix",
    OriginatingChannel: "matrix",
    OriginatingTo: "room:!room:example.org",
    AccountId: "default",
    MessageThreadId: "$thread-1",
    ...overrides,
  });
}

function createMatrixRoomCommandParams(commandBody: string, overrides?: Record<string, unknown>) {
  return buildCommandTestParams(commandBody, baseCfg, {
    Provider: "matrix",
    Surface: "matrix",
    OriginatingChannel: "matrix",
    OriginatingTo: "room:!room:example.org",
    AccountId: "default",
    ...overrides,
  });
}

function createFakeBinding(overrides: Partial<FakeBinding> = {}): FakeBinding {
  const now = Date.now();
  return {
    accountId: "default",
    channelId: "parent-1",
    threadId: "thread-1",
    targetKind: "subagent",
    targetSessionKey: "agent:main:subagent:child",
    agentId: "main",
    boundBy: "user-1",
    boundAt: now,
    lastActivityAt: now,
    ...overrides,
  };
}

function createTelegramBinding(overrides?: Partial<SessionBindingRecord>): SessionBindingRecord {
  return {
    bindingId: "default:-100200300:topic:77",
    targetSessionKey: "agent:main:subagent:child",
    targetKind: "subagent",
    conversation: {
      channel: "telegram",
      accountId: "default",
      conversationId: "-100200300:topic:77",
    },
    status: "active",
    boundAt: Date.now(),
    metadata: {
      boundBy: "user-1",
      lastActivityAt: Date.now(),
      idleTimeoutMs: 24 * 60 * 60 * 1000,
      maxAgeMs: 0,
    },
    ...overrides,
  };
}

function createMatrixBinding(overrides?: Partial<SessionBindingRecord>): SessionBindingRecord {
  return {
    bindingId: "default:$thread-1",
    targetSessionKey: "agent:main:subagent:child",
    targetKind: "subagent",
    conversation: {
      channel: "matrix",
      accountId: "default",
      conversationId: "$thread-1",
      parentConversationId: "!room:example.org",
    },
    status: "active",
    boundAt: Date.now(),
    metadata: {
      boundBy: "user-1",
      lastActivityAt: Date.now(),
      idleTimeoutMs: 24 * 60 * 60 * 1000,
      maxAgeMs: 0,
    },
    ...overrides,
  };
}

function expectIdleTimeoutSetReply(
  mock: ReturnType<typeof vi.fn>,
  text: string,
  idleTimeoutMs: number,
  idleTimeoutLabel: string,
) {
  expect(mock).toHaveBeenCalledWith({
    targetSessionKey: "agent:main:subagent:child",
    accountId: "default",
    idleTimeoutMs,
  });
  expect(text).toContain(`Idle timeout set to ${idleTimeoutLabel}`);
  expect(text).toContain("2026-02-20T02:00:00.000Z");
}

function createFakeThreadBindingManager(binding: FakeBinding | null) {
  return {
    getByThreadId: vi.fn((_threadId: string) => binding),
    getIdleTimeoutMs: vi.fn(() => 24 * 60 * 60 * 1000),
    getMaxAgeMs: vi.fn(() => 0),
  };
}

beforeEach(() => {
  hoisted.archiveSessionTranscriptsMock.mockReset().mockReturnValue([]);
  hoisted.readSessionPreviewItemsFromTranscriptMock.mockReset().mockReturnValue([]);
});

describe("/session idle and /session max-age", () => {
  beforeEach(() => {
    hoisted.getThreadBindingManagerMock.mockReset();
    hoisted.setThreadBindingIdleTimeoutBySessionKeyMock.mockReset();
    hoisted.setThreadBindingMaxAgeBySessionKeyMock.mockReset();
    hoisted.setMatrixThreadBindingIdleTimeoutBySessionKeyMock.mockReset();
    hoisted.setMatrixThreadBindingMaxAgeBySessionKeyMock.mockReset();
    hoisted.setTelegramThreadBindingIdleTimeoutBySessionKeyMock.mockReset();
    hoisted.setTelegramThreadBindingMaxAgeBySessionKeyMock.mockReset();
    hoisted.sessionBindingResolveByConversationMock.mockReset().mockReturnValue(null);
    vi.useRealTimers();
  });

  it("sets idle timeout for the focused Discord session", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-02-20T00:00:00.000Z"));

    const binding = createFakeBinding();
    hoisted.getThreadBindingManagerMock.mockReturnValue(createFakeThreadBindingManager(binding));
    hoisted.setThreadBindingIdleTimeoutBySessionKeyMock.mockReturnValue([
      {
        ...binding,
        lastActivityAt: Date.now(),
        idleTimeoutMs: 2 * 60 * 60 * 1000,
      },
    ]);

    const result = await handleSessionCommand(createDiscordCommandParams("/session idle 2h"), true);
    const text = result?.reply?.text ?? "";

    expectIdleTimeoutSetReply(
      hoisted.setThreadBindingIdleTimeoutBySessionKeyMock,
      text,
      2 * 60 * 60 * 1000,
      "2h",
    );
  });

  it("shows active idle timeout when no value is provided", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-02-20T00:00:00.000Z"));

    const binding = createFakeBinding({
      idleTimeoutMs: 2 * 60 * 60 * 1000,
      lastActivityAt: Date.now(),
    });
    hoisted.getThreadBindingManagerMock.mockReturnValue(createFakeThreadBindingManager(binding));

    const result = await handleSessionCommand(createDiscordCommandParams("/session idle"), true);
    expect(result?.reply?.text).toContain("Idle timeout active (2h");
    expect(result?.reply?.text).toContain("2026-02-20T02:00:00.000Z");
  });

  it("sets max age for the focused Discord session", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-02-20T00:00:00.000Z"));

    const binding = createFakeBinding();
    hoisted.getThreadBindingManagerMock.mockReturnValue(createFakeThreadBindingManager(binding));
    hoisted.setThreadBindingMaxAgeBySessionKeyMock.mockReturnValue([
      {
        ...binding,
        boundAt: Date.now(),
        maxAgeMs: 3 * 60 * 60 * 1000,
      },
    ]);

    const result = await handleSessionCommand(
      createDiscordCommandParams("/session max-age 3h"),
      true,
    );
    const text = result?.reply?.text ?? "";

    expect(hoisted.setThreadBindingMaxAgeBySessionKeyMock).toHaveBeenCalledWith({
      targetSessionKey: "agent:main:subagent:child",
      accountId: "default",
      maxAgeMs: 3 * 60 * 60 * 1000,
    });
    expect(text).toContain("Max age set to 3h");
    expect(text).toContain("2026-02-20T03:00:00.000Z");
  });

  it("sets idle timeout for focused Telegram conversations", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-02-20T00:00:00.000Z"));

    hoisted.sessionBindingResolveByConversationMock.mockReturnValue(createTelegramBinding());
    hoisted.setTelegramThreadBindingIdleTimeoutBySessionKeyMock.mockReturnValue([
      {
        targetSessionKey: "agent:main:subagent:child",
        boundAt: Date.now(),
        lastActivityAt: Date.now(),
        idleTimeoutMs: 2 * 60 * 60 * 1000,
      },
    ]);

    const result = await handleSessionCommand(
      createTelegramCommandParams("/session idle 2h"),
      true,
    );
    const text = result?.reply?.text ?? "";

    expectIdleTimeoutSetReply(
      hoisted.setTelegramThreadBindingIdleTimeoutBySessionKeyMock,
      text,
      2 * 60 * 60 * 1000,
      "2h",
    );
  });

  it("sets idle timeout for focused Matrix threads", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-02-20T00:00:00.000Z"));

    hoisted.sessionBindingResolveByConversationMock.mockReturnValue(createMatrixBinding());
    hoisted.setMatrixThreadBindingIdleTimeoutBySessionKeyMock.mockReturnValue([
      {
        targetSessionKey: "agent:main:subagent:child",
        boundAt: Date.now(),
        lastActivityAt: Date.now(),
        idleTimeoutMs: 2 * 60 * 60 * 1000,
      },
    ]);

    const result = await handleSessionCommand(
      createMatrixThreadCommandParams("/session idle 2h"),
      true,
    );
    const text = result?.reply?.text ?? "";

    expectIdleTimeoutSetReply(
      hoisted.setMatrixThreadBindingIdleTimeoutBySessionKeyMock,
      text,
      2 * 60 * 60 * 1000,
      "2h",
    );
  });

  it("sets max age for focused Matrix threads", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-02-20T00:00:00.000Z"));

    const boundAt = Date.parse("2026-02-19T22:00:00.000Z");
    hoisted.sessionBindingResolveByConversationMock.mockReturnValue(
      createMatrixBinding({ boundAt }),
    );
    hoisted.setMatrixThreadBindingMaxAgeBySessionKeyMock.mockReturnValue([
      {
        targetSessionKey: "agent:main:subagent:child",
        boundAt,
        lastActivityAt: Date.now(),
        maxAgeMs: 3 * 60 * 60 * 1000,
      },
    ]);

    const result = await handleSessionCommand(
      createMatrixThreadCommandParams("/session max-age 3h"),
      true,
    );
    const text = result?.reply?.text ?? "";

    expect(hoisted.setMatrixThreadBindingMaxAgeBySessionKeyMock).toHaveBeenCalledWith({
      targetSessionKey: "agent:main:subagent:child",
      accountId: "default",
      maxAgeMs: 3 * 60 * 60 * 1000,
    });
    expect(text).toContain("Max age set to 3h");
    expect(text).toContain("2026-02-20T01:00:00.000Z");
  });

  it("reports Telegram max-age expiry from the original bind time", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-02-20T00:00:00.000Z"));

    const boundAt = Date.parse("2026-02-19T22:00:00.000Z");
    hoisted.sessionBindingResolveByConversationMock.mockReturnValue(
      createTelegramBinding({ boundAt }),
    );
    hoisted.setTelegramThreadBindingMaxAgeBySessionKeyMock.mockReturnValue([
      {
        targetSessionKey: "agent:main:subagent:child",
        boundAt,
        lastActivityAt: Date.now(),
        maxAgeMs: 3 * 60 * 60 * 1000,
      },
    ]);

    const result = await handleSessionCommand(
      createTelegramCommandParams("/session max-age 3h"),
      true,
    );
    const text = result?.reply?.text ?? "";

    expect(hoisted.setTelegramThreadBindingMaxAgeBySessionKeyMock).toHaveBeenCalledWith({
      targetSessionKey: "agent:main:subagent:child",
      accountId: "default",
      maxAgeMs: 3 * 60 * 60 * 1000,
    });
    expect(text).toContain("Max age set to 3h");
    expect(text).toContain("2026-02-20T01:00:00.000Z");
  });

  it("disables max age when set to off", async () => {
    const binding = createFakeBinding({ maxAgeMs: 2 * 60 * 60 * 1000 });
    hoisted.getThreadBindingManagerMock.mockReturnValue(createFakeThreadBindingManager(binding));
    hoisted.setThreadBindingMaxAgeBySessionKeyMock.mockReturnValue([{ ...binding, maxAgeMs: 0 }]);

    const result = await handleSessionCommand(
      createDiscordCommandParams("/session max-age off"),
      true,
    );

    expect(hoisted.setThreadBindingMaxAgeBySessionKeyMock).toHaveBeenCalledWith({
      targetSessionKey: "agent:main:subagent:child",
      accountId: "default",
      maxAgeMs: 0,
    });
    expect(result?.reply?.text).toContain("Max age disabled");
  });

  it("is unavailable outside discord and telegram", async () => {
    const params = buildCommandTestParams("/session idle 2h", baseCfg);
    const result = await handleSessionCommand(params, true);
    expect(result?.reply?.text).toContain(
      "currently available for Discord, Matrix, and Telegram bound sessions",
    );
  });

  it("requires a focused Matrix thread for lifecycle updates", async () => {
    const result = await handleSessionCommand(
      createMatrixRoomCommandParams("/session idle 2h"),
      true,
    );

    expect(result?.reply?.text).toContain("must be run inside a focused Matrix thread");
    expect(hoisted.setMatrixThreadBindingIdleTimeoutBySessionKeyMock).not.toHaveBeenCalled();
  });

  it("requires binding owner for lifecycle updates", async () => {
    const binding = createFakeBinding({ boundBy: "owner-1" });
    hoisted.getThreadBindingManagerMock.mockReturnValue(createFakeThreadBindingManager(binding));

    const result = await handleSessionCommand(
      createDiscordCommandParams("/session idle 2h", {
        SenderId: "other-user",
      }),
      true,
    );

    expect(hoisted.setThreadBindingIdleTimeoutBySessionKeyMock).not.toHaveBeenCalled();
    expect(result?.reply?.text).toContain("Only owner-1 can update session lifecycle settings");
  });
});

describe("/session switch snapshot restore", () => {
  it("restores token + compaction snapshot from history", async () => {
    const params = buildCommandTestParams("/session back", baseCfg);
    const now = Date.now();
    params.sessionEntry = {
      sessionId: "session-current",
      updatedAt: now,
      inputTokens: 12,
      outputTokens: 3,
      cacheRead: 5,
      cacheWrite: 1,
      totalTokens: 18,
      totalTokensFresh: true,
      contextTokens: 200_000,
      compactionCount: 2,
      memoryFlushAt: now - 10_000,
      memoryFlushCompactionCount: 2,
      sessionHistory: [
        {
          sessionId: "session-old",
          createdAt: now - 1_000,
          metadata: {
            inputTokens: 101,
            outputTokens: 7,
            cacheRead: 42,
            cacheWrite: 0,
            totalTokens: 143,
            totalTokensFresh: true,
            contextTokens: 128_000,
            compactionCount: 4,
            memoryFlushAt: now - 5_000,
            memoryFlushCompactionCount: 4,
          },
        },
      ],
    };
    params.sessionStore = { [params.sessionKey]: params.sessionEntry };

    const result = await handleSessionCommand(params, true);

    expect(result?.reply?.text).toContain("Switched to session #2");
    expect(params.sessionEntry.sessionId).toBe("session-old");
    expect(params.sessionEntry.inputTokens).toBe(101);
    expect(params.sessionEntry.outputTokens).toBe(7);
    expect(params.sessionEntry.cacheRead).toBe(42);
    expect(params.sessionEntry.cacheWrite).toBe(0);
    expect(params.sessionEntry.totalTokens).toBe(143);
    expect(params.sessionEntry.totalTokensFresh).toBe(true);
    expect(params.sessionEntry.contextTokens).toBe(128_000);
    expect(params.sessionEntry.compactionCount).toBe(4);
    expect(params.sessionEntry.memoryFlushAt).toBe(now - 5_000);
    expect(params.sessionEntry.memoryFlushCompactionCount).toBe(4);
  });

  it("clears snapshot fields when history metadata is missing", async () => {
    const params = buildCommandTestParams("/session back", baseCfg);
    const now = Date.now();
    params.sessionEntry = {
      sessionId: "session-current",
      updatedAt: now,
      sendPolicy: "deny",
      queueMode: "interrupt",
      queueDebounceMs: 250,
      queueCap: 9,
      queueDrop: "old",
      inputTokens: 12,
      outputTokens: 3,
      cacheRead: 5,
      cacheWrite: 1,
      totalTokens: 18,
      totalTokensFresh: true,
      contextTokens: 200_000,
      compactionCount: 2,
      memoryFlushAt: now - 10_000,
      memoryFlushCompactionCount: 2,
      sessionHistory: [
        {
          sessionId: "session-old",
          createdAt: now - 1_000,
          metadata: {},
        },
      ],
    };
    params.sessionStore = { [params.sessionKey]: params.sessionEntry };

    await handleSessionCommand(params, true);

    expect(params.sessionEntry.sessionId).toBe("session-old");
    expect(params.sessionEntry.sendPolicy).toBeUndefined();
    expect(params.sessionEntry.queueMode).toBeUndefined();
    expect(params.sessionEntry.queueDebounceMs).toBeUndefined();
    expect(params.sessionEntry.queueCap).toBeUndefined();
    expect(params.sessionEntry.queueDrop).toBeUndefined();
    expect(params.sessionEntry.inputTokens).toBeUndefined();
    expect(params.sessionEntry.outputTokens).toBeUndefined();
    expect(params.sessionEntry.cacheRead).toBeUndefined();
    expect(params.sessionEntry.cacheWrite).toBeUndefined();
    expect(params.sessionEntry.totalTokens).toBeUndefined();
    expect(params.sessionEntry.totalTokensFresh).toBe(false);
    expect(params.sessionEntry.contextTokens).toBeUndefined();
    expect(params.sessionEntry.compactionCount).toBe(0);
    expect(params.sessionEntry.memoryFlushAt).toBeUndefined();
    expect(params.sessionEntry.memoryFlushCompactionCount).toBeUndefined();
  });

  it("restores sessionFile from history when switching sessions", async () => {
    const params = buildCommandTestParams("/session back", baseCfg);
    const now = Date.now();
    params.sessionEntry = {
      sessionId: "session-current",
      sessionFile: "/tmp/current.jsonl",
      updatedAt: now,
      sessionHistory: [
        {
          sessionId: "session-old",
          sessionFile: "/tmp/old.jsonl",
          createdAt: now - 1_000,
          metadata: {},
        },
      ],
    };
    params.sessionStore = { [params.sessionKey]: params.sessionEntry };

    await handleSessionCommand(params, true);

    expect(params.sessionEntry.sessionId).toBe("session-old");
    expect(params.sessionEntry.sessionFile).toBe("/tmp/old.jsonl");
    expect(params.sessionEntry.sessionHistory).toEqual([
      expect.objectContaining({
        sessionId: "session-current",
        sessionFile: "/tmp/current.jsonl",
      }),
    ]);
  });

  it("round-trips send and queue settings through session history", async () => {
    const params = buildCommandTestParams("/session back", baseCfg);
    const now = Date.now();
    params.sessionEntry = {
      sessionId: "session-current",
      updatedAt: now,
      sendPolicy: "deny",
      queueMode: "interrupt",
      queueDebounceMs: 250,
      queueCap: 9,
      queueDrop: "old",
      sessionHistory: [
        {
          sessionId: "session-old",
          createdAt: now - 1_000,
          metadata: {
            sendPolicy: "allow",
            queueMode: "collect",
            queueDebounceMs: 1_500,
            queueCap: 3,
            queueDrop: "summarize",
          },
        },
      ],
    };
    params.sessionStore = { [params.sessionKey]: params.sessionEntry };

    await handleSessionCommand(params, true);

    expect(params.sessionEntry.sessionId).toBe("session-old");
    expect(params.sessionEntry.sendPolicy).toBe("allow");
    expect(params.sessionEntry.queueMode).toBe("collect");
    expect(params.sessionEntry.queueDebounceMs).toBe(1_500);
    expect(params.sessionEntry.queueCap).toBe(3);
    expect(params.sessionEntry.queueDrop).toBe("summarize");
    expect(params.sessionEntry.sessionHistory).toEqual([
      expect.objectContaining({
        sessionId: "session-current",
        metadata: expect.objectContaining({
          sendPolicy: "deny",
          queueMode: "interrupt",
          queueDebounceMs: 250,
          queueCap: 9,
          queueDrop: "old",
        }),
      }),
    ]);

    await handleSessionCommand(params, true);

    expect(params.sessionEntry.sessionId).toBe("session-current");
    expect(params.sessionEntry.sendPolicy).toBe("deny");
    expect(params.sessionEntry.queueMode).toBe("interrupt");
    expect(params.sessionEntry.queueDebounceMs).toBe(250);
    expect(params.sessionEntry.queueCap).toBe(9);
    expect(params.sessionEntry.queueDrop).toBe("old");
  });

  it("uses history item sessionFile for previews and evicted transcript archiving", async () => {
    hoisted.readSessionPreviewItemsFromTranscriptMock.mockReturnValue([
      { role: "assistant", text: "hello from old session" },
    ]);

    const params = buildCommandTestParams("/session back", {
      ...baseCfg,
      session: { ...baseCfg.session, historyLimit: 1 },
    });
    const now = Date.now();
    params.storePath = "/tmp/sessions.json";
    params.agentId = "main";
    params.sessionEntry = {
      sessionId: "session-current",
      sessionFile: "/tmp/current.jsonl",
      updatedAt: now,
      sessionHistory: [
        {
          sessionId: "session-evict",
          sessionFile: "/tmp/evict.jsonl",
          createdAt: now - 2_000,
          metadata: {},
        },
        {
          sessionId: "session-old",
          sessionFile: "/tmp/old.jsonl",
          createdAt: now - 1_000,
          metadata: {},
        },
      ],
    };
    params.sessionStore = { [params.sessionKey]: params.sessionEntry };

    const result = await handleSessionCommand(params, true);

    expect(result?.reply?.text).toContain("Recent: 🤖 hello from old session");
    expect(hoisted.readSessionPreviewItemsFromTranscriptMock).toHaveBeenCalledWith(
      "session-old",
      "/tmp/sessions.json",
      "/tmp/old.jsonl",
      "main",
      1,
      160,
    );
    expect(hoisted.archiveSessionTranscriptsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: "session-evict",
        sessionFile: "/tmp/evict.jsonl",
        storePath: "/tmp/sessions.json",
        agentId: "main",
        reason: "reset",
      }),
    );
  });

  it("ignores /sessions outside ordinary direct chats", async () => {
    const params = buildCommandTestParams("/sessions", baseCfg, {
      ChatType: "group",
      OriginatingTo: "chat:group-1",
    });
    params.isGroup = true;
    const sessionEntry: SessionEntry = {
      sessionId: "session-current",
      updatedAt: Date.now(),
      sessionHistory: [],
    };
    params.sessionEntry = sessionEntry;

    const result = await handleSessionsListCommand(params, true);

    expect(result).toBeNull();
  });

  it("ignores /session back in threaded contexts but still allows /session idle", async () => {
    const threadParams = createDiscordCommandParams("/session back");
    const threadEntry: SessionEntry = {
      sessionId: "session-current",
      updatedAt: Date.now(),
      sessionHistory: [{ sessionId: "session-old", createdAt: Date.now() - 1_000, metadata: {} }],
    };
    threadParams.sessionEntry = threadEntry;
    threadParams.sessionStore = { [threadParams.sessionKey]: threadEntry };

    await expect(handleSessionCommand(threadParams, true)).resolves.toBeNull();

    const binding = createFakeBinding();
    hoisted.getThreadBindingManagerMock.mockReturnValue(createFakeThreadBindingManager(binding));
    hoisted.setThreadBindingIdleTimeoutBySessionKeyMock.mockReturnValue([
      {
        ...binding,
        idleTimeoutMs: 2 * 60 * 60 * 1000,
        maxAgeMs: binding.maxAgeMs,
      },
    ]);
    const idleResult = await handleSessionCommand(
      createDiscordCommandParams("/session idle 2h"),
      true,
    );
    expect(idleResult?.reply?.text).toContain("Idle timeout set to 2h");
  });

  it("reports ambiguous session id prefixes instead of falling back to not found", async () => {
    const params = buildCommandTestParams("/session abc", baseCfg);
    const now = Date.now();
    params.sessionEntry = {
      sessionId: "session-current",
      updatedAt: now,
      sessionHistory: [
        {
          sessionId: "abc11111-oldest",
          createdAt: now - 2_000,
          metadata: {},
        },
        {
          sessionId: "abc22222-newer",
          createdAt: now - 1_000,
          metadata: {},
        },
      ],
    };
    params.sessionStore = { [params.sessionKey]: params.sessionEntry };

    const result = await handleSessionCommand(params, true);

    expect(result?.reply?.text).toContain("Ambiguous session prefix: abc");
    expect(result?.reply?.text).toContain("Matches 2 sessions");
    expect(params.sessionEntry.sessionId).toBe("session-current");
  });
});
