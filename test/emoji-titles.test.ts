import { describe, expect, test } from "bun:test";
import plugin, {
  compileProjects,
  compileTopics,
  createPlugin,
  emojiRules,
  hybridTitle,
  projectEmoji,
  splitLeadingEmoji,
  topicEmoji,
  DEFAULT_PROJECT,
  DEFAULT_TOPIC,
  PROJECT_EMOJIS,
  TOPIC_RULES,
  type EmojiTitlesOptions,
} from "../src/emoji-titles.ts";

// ---------------------------------------------------------------------------
// Test doubles for the OpenCode v2 plugin context
// ---------------------------------------------------------------------------

type Bus = {
  push: (event: any) => void;
  close: () => void;
  subscribe: (opts?: { signal?: AbortSignal }) => AsyncGenerator<any>;
};

function createBus(): Bus {
  const queue: any[] = [];
  let wake: (() => void) | null = null;
  let closed = false;

  const subscribe = async function* (opts: { signal?: AbortSignal } = {}) {
    const signal = opts.signal;
    const onAbort = () => {
      const w = wake;
      wake = null;
      w?.();
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      while (!closed && !signal?.aborted) {
        const next = queue.shift();
        if (next !== undefined) {
          yield next;
          continue;
        }
        await new Promise<void>((resolve) => {
          wake = () => resolve();
          if (signal?.aborted || closed) resolve();
        });
      }
    } finally {
      signal?.removeEventListener("abort", onAbort);
    }
  };

  return {
    push(event: any) {
      queue.push(event);
      const w = wake;
      wake = null;
      w?.();
    },
    close() {
      closed = true;
      const w = wake;
      wake = null;
      w?.();
    },
    subscribe,
  };
}

type MockOptions = {
  directories?: Record<string, string>;
  failLookup?: boolean;
  failUpdateFor?: string[];
};

function createMockCtx(opts: MockOptions = {}) {
  const hooks = new Map<string, (event: any) => any>();
  const updates: Array<{ sessionID: string; title: string }> = [];
  const bus = createBus();
  const failUpdateFor = new Set(opts.failUpdateFor ?? []);
  let getCalls = 0;

  const ctx = {
    session: {
      hook(name: string, fn: (event: any) => any) {
        hooks.set(name, fn);
      },
      async get({ sessionID }: { sessionID: string }) {
        getCalls += 1;
        if (opts.failLookup) throw new Error("lookup failed");
        const directory = opts.directories?.[sessionID];
        return { location: { directory } };
      },
      async update({ sessionID, title }: { sessionID: string; title: string }) {
        if (failUpdateFor.has(sessionID)) throw new Error("update failed");
        updates.push({ sessionID, title });
      },
    },
    event: { subscribe: bus.subscribe },
  };

  return {
    ctx,
    bus,
    updates,
    hooks,
    getCalls: () => getCalls,
    async fireTitle(event: any) {
      const fn = hooks.get("title");
      if (!fn) throw new Error("title hook was not registered");
      await fn(event);
    },
  };
}

const tick = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));

async function setup(options: EmojiTitlesOptions = {}, mockOpts: MockOptions = {}) {
  const mock = createMockCtx(mockOpts);
  const instance = createPlugin(options);
  const dispose = await instance.setup(mock.ctx);
  return { ...mock, instance, dispose };
}

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

describe("projectEmoji", () => {
  test("matches an exact project path", () => {
    expect(projectEmoji("/home/workspace/Projects/QuestCraft")).toBe("🎮");
  });

  test("matches nested paths under a project", () => {
    expect(projectEmoji("/home/workspace/Projects/QuestCraft/app/src")).toBe("🎮");
  });

  test("ignores trailing slashes", () => {
    expect(projectEmoji("/home/workspace/Projects/QuestCraft/")).toBe("🎮");
    expect(projectEmoji("/home/workspace/Projects/QuestCraft///")).toBe("🎮");
  });

  test("does not match sibling paths that share a name prefix", () => {
    // QuestCraftXYZ is not QuestCraft; it falls through to the parent Projects entry.
    expect(projectEmoji("/home/workspace/Projects/QuestCraftXYZ")).toBe("📁");
  });

  test("prefers the first matching prefix (specific entries before parents)", () => {
    expect(projectEmoji("/home/workspace/Narasimha/notes")).toBe("🛡️");
    expect(projectEmoji("/home/workspace/Datasets")).toBe("🏠");
  });

  test("returns the fallback for empty or missing directories", () => {
    expect(projectEmoji(undefined)).toBe(DEFAULT_PROJECT);
    expect(projectEmoji("")).toBe(DEFAULT_PROJECT);
    expect(projectEmoji(null)).toBe(DEFAULT_PROJECT);
    expect(projectEmoji("/some/other/place")).toBe(DEFAULT_PROJECT);
  });

  test("supports custom project lists and fallbacks", () => {
    const projects: [string, string][] = [
      ["/work/app", "💼"],
      ["/work", "🏢"],
    ];
    expect(projectEmoji("/work/app/src", projects, "📦")).toBe("💼");
    expect(projectEmoji("/work/other", projects, "📦")).toBe("🏢");
    expect(projectEmoji("/elsewhere", projects, "📦")).toBe("📦");
  });

  test("skips empty prefixes instead of matching everything", () => {
    expect(projectEmoji("/home/workspace", [["", "❌"], ["/home/workspace", "🏠"]], "📦")).toBe("🏠");
  });
});

describe("topicEmoji", () => {
  const cases: Array<[string, string]> = [
    ["Fix login bug", "🐛"],
    ["Add dark mode feature", "✨"],
    ["Record a demo video", "🎬"],
    ["Review dashboard stats", "📊"],
    ["Deploy release 1.2", "🚀"],
    ["Security audit findings", "🔍"],
    ["Server config update", "⚙️"],
    ["Run eval suite", "🧪"],
    ["Scheduled automation feed", "🤖"],
    ["Say hello", "💬"],
  ];

  for (const [title, expected] of cases) {
    test(`maps "${title}" to ${expected}`, () => {
      expect(topicEmoji(title)).toBe(expected);
    });
  }

  test("is case-insensitive", () => {
    expect(topicEmoji("FIX THE BUG")).toBe("🐛");
  });

  test("uses the first matching rule in order", () => {
    expect(topicEmoji("test the bug fix")).toBe("🧪");
  });

  test("returns the fallback for empty input", () => {
    expect(topicEmoji("")).toBe(DEFAULT_TOPIC);
    expect(topicEmoji(undefined)).toBe(DEFAULT_TOPIC);
  });

  test("supports custom rules and fallbacks", () => {
    expect(topicEmoji("ship it", [[/ship/i, "🚢"]], "❓")).toBe("🚢");
    expect(topicEmoji("something else", [[/ship/i, "🚢"]], "❓")).toBe("❓");
  });

  test("every built-in topic rule is a RegExp with an emoji", () => {
    for (const [re, emoji] of TOPIC_RULES) {
      expect(re).toBeInstanceOf(RegExp);
      expect(typeof emoji).toBe("string");
      expect(emoji.length).toBeGreaterThan(0);
    }
  });
});

describe("splitLeadingEmoji", () => {
  test("splits a leading emoji from the rest", () => {
    expect(splitLeadingEmoji("✨ hello")).toEqual({ base: "✨", raw: "✨", rest: " hello" });
  });

  test("keeps a variation selector in raw while exposing the base codepoint", () => {
    expect(splitLeadingEmoji("🛣️ road")).toEqual({ base: "🛣", raw: "🛣️", rest: " road" });
  });

  test("returns null when the title does not start with an emoji", () => {
    expect(splitLeadingEmoji("plain text")).toBeNull();
    expect(splitLeadingEmoji("  ✨ spaced")).toBeNull();
    expect(splitLeadingEmoji("")).toBeNull();
    expect(splitLeadingEmoji(undefined)).toBeNull();
  });
});

describe("emojiRules", () => {
  test("asks for exactly two emojis and embeds the project emoji", () => {
    const rules = emojiRules("🎮");
    expect(rules).toContain("exactly two emojis");
    expect(rules).toContain("first the project emoji 🎮");
    expect(rules).toContain('Example: "🎮✨ Private beta launch readiness".');
  });
});

describe("hybridTitle", () => {
  test("prefixes project and topic emojis when none are present", () => {
    expect(hybridTitle("Fix login bug", "🧭")).toBe("🧭🐛 Fix login bug");
  });

  test("leaves an already canonical title unchanged", () => {
    expect(hybridTitle("🧭🐛 Fix login bug", "🧭")).toBe("🧭🐛 Fix login bug");
  });

  test("replaces a foreign project emoji", () => {
    expect(hybridTitle("🐛 Fix login bug", "🧭")).toBe("🧭🐛 Fix login bug");
  });

  test("adds a topic emoji when only the project emoji is present", () => {
    expect(hybridTitle("🧭 Fix login bug", "🧭")).toBe("🧭🐛 Fix login bug");
  });

  test("prefixes the project emoji when a different project emoji leads", () => {
    expect(hybridTitle("🎮🐛 Quest bug", "🧭")).toBe("🧭🎮🐛 Quest bug");
  });

  test("handles project emojis with variation selectors", () => {
    expect(hybridTitle("🛣️🐛 potholes", "🛣️")).toBe("🛣️🐛 potholes");
    expect(hybridTitle("🛣️ potholes", "🛣️")).toBe("🛣️💬 potholes");
  });

  test("normalizes spacing between the two emojis and the title", () => {
    expect(hybridTitle("🧭🐛Fix", "🧭")).toBe("🧭🐛 Fix");
    expect(hybridTitle("🧭🐛", "🧭")).toBe("🧭🐛");
    expect(hybridTitle("🧭  Fix login bug", "🧭")).toBe("🧭🐛 Fix login bug");
  });

  test("handles a bare project emoji without leaving a trailing space", () => {
    expect(hybridTitle("🧭", "🧭")).toBe("🧭💬");
  });

  test("returns empty or whitespace-only titles unchanged", () => {
    expect(hybridTitle("", "🧭")).toBe("");
    expect(hybridTitle("   ", "🧭")).toBe("   ");
  });

  test("uses custom topic rules", () => {
    expect(hybridTitle("Ship release", "🧭", [[/ship/i, "🚢"]], "❓")).toBe("🧭🚢 Ship release");
    expect(hybridTitle("Something", "🧭", [[/ship/i, "🚢"]], "❓")).toBe("🧭❓ Something");
  });
});

// ---------------------------------------------------------------------------
// Plugin wiring
// ---------------------------------------------------------------------------

describe("plugin default export", () => {
  test("exposes id emoji-titles and a setup function", () => {
    expect(plugin.id).toBe("emoji-titles");
    expect(typeof plugin.setup).toBe("function");
  });

  test("createPlugin accepts a custom id and options", () => {
    const custom = createPlugin({ id: "custom-emoji" });
    expect(custom.id).toBe("custom-emoji");
  });

  test("shipped defaults are non-empty and ordered from specific to general", () => {
    expect(PROJECT_EMOJIS.length).toBeGreaterThan(0);
    const quest = PROJECT_EMOJIS.findIndex(([p]) => p === "/home/workspace/Projects/QuestCraft");
    const projects = PROJECT_EMOJIS.findIndex(([p]) => p === "/home/workspace/Projects");
    expect(quest).toBeGreaterThanOrEqual(0);
    expect(quest).toBeLessThan(projects);
  });

  test("does not use top-level imports so the single-file loader can load it", async () => {
    const source = await Bun.file(new URL("../src/emoji-titles.ts", import.meta.url)).text();
    const importLines = source
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => /^import\s/.test(line) || /^export\s+.*\s+from\s+/.test(line));
    expect(importLines).toEqual([]);
  });
});

describe("setup: title hook", () => {
  test("pushes a rule text mentioning the project emoji", async () => {
    const { fireTitle } = await setup({}, { directories: { s1: "/home/workspace/Projects/QuestCraft" } });
    const system: any[] = [];
    await fireTitle({ sessionID: "s1", system });
    expect(system).toHaveLength(1);
    expect(system[0].type).toBe("text");
    expect(system[0].text).toContain("exactly two emojis");
    expect(system[0].text).toContain("project emoji 🎮");
  });

  test("falls back to the default project when session lookup fails", async () => {
    const { fireTitle } = await setup({}, { failLookup: true });
    const system: any[] = [];
    await fireTitle({ sessionID: "s1", system });
    expect(system).toHaveLength(1);
    expect(system[0].text).toContain(`project emoji ${DEFAULT_PROJECT}`);
  });

  test("falls back to the default project when the session has no directory", async () => {
    const { fireTitle } = await setup({}, { directories: {} });
    const system: any[] = [];
    await fireTitle({ sessionID: "unknown", system });
    expect(system[0].text).toContain(`project emoji ${DEFAULT_PROJECT}`);
  });

  test("ignores malformed events without throwing or pushing", async () => {
    const { fireTitle } = await setup();
    const system: any[] = [];
    for (const ev of [null, undefined, {}, { sessionID: "s1" }, { sessionID: "s1", system: "nope" }, { system }]) {
      await expect(fireTitle(ev)).resolves.toBeUndefined();
    }
    expect(system).toHaveLength(0);
  });

  test("supports several title hooks per session without duplicate pushes on the same event", async () => {
    const { fireTitle } = await setup({}, { directories: { s1: "/root" } });
    const a: any[] = [];
    const b: any[] = [];
    await fireTitle({ sessionID: "s1", system: a });
    await fireTitle({ sessionID: "s1", system: b });
    expect(a).toHaveLength(1);
    expect(b).toHaveLength(1);
    expect(a[0].text).toContain("project emoji 🏠");
    expect(b[0].text).toContain("project emoji 🏠");
  });
});

describe("setup: session.renamed normalization", () => {
  test("normalizes a title after its title hook fired", async () => {
    const { fireTitle, bus, updates } = await setup(
      {},
      { directories: { s1: "/home/workspace/Projects/QuestCraft" } },
    );
    await fireTitle({ sessionID: "s1", system: [] });
    bus.push({ type: "session.renamed", data: { sessionID: "s1", title: "Fix the bug" } });
    await tick();
    expect(updates).toEqual([{ sessionID: "s1", title: "🎮🐛 Fix the bug" }]);
  });

  test("ignores renames for sessions with no pending title hook", async () => {
    const { bus, updates } = await setup({}, { directories: { s2: "/root" } });
    bus.push({ type: "session.renamed", data: { sessionID: "s2", title: "Fix the bug" } });
    await tick();
    expect(updates).toEqual([]);
  });

  test("ignores unrelated event types and malformed rename events", async () => {
    const { fireTitle, bus, updates } = await setup({}, { directories: { s1: "/root" } });
    await fireTitle({ sessionID: "s1", system: [] });
    bus.push({ type: "session.created", data: { sessionID: "s1", title: "Fix bug" } });
    bus.push({ type: "session.renamed", data: {} });
    bus.push({ type: "session.renamed", data: { sessionID: "s1" } });
    await tick();
    expect(updates).toEqual([]);
  });

  test("does not call update when the title is already canonical", async () => {
    const { fireTitle, bus, updates } = await setup({}, { directories: { s1: "/root" } });
    await fireTitle({ sessionID: "s1", system: [] });
    bus.push({ type: "session.renamed", data: { sessionID: "s1", title: "🏠🐛 Fix bug" } });
    await tick();
    expect(updates).toEqual([]);
  });

  test("normalizes each pending session only once", async () => {
    const { fireTitle, bus, updates } = await setup({}, { directories: { s1: "/root" } });
    await fireTitle({ sessionID: "s1", system: [] });
    bus.push({ type: "session.renamed", data: { sessionID: "s1", title: "Fix bug" } });
    await tick();
    bus.push({ type: "session.renamed", data: { sessionID: "s1", title: "Another fix" } });
    await tick();
    expect(updates).toEqual([{ sessionID: "s1", title: "🏠🐛 Fix bug" }]);
  });

  test("tracks multiple sessions independently", async () => {
    const { fireTitle, bus, updates } = await setup(
      {},
      { directories: { s1: "/home/workspace/Projects/QuestCraft", s2: "/root/zo-management" } },
    );
    await fireTitle({ sessionID: "s1", system: [] });
    await fireTitle({ sessionID: "s2", system: [] });
    bus.push({ type: "session.renamed", data: { sessionID: "s2", title: "Add automation" } });
    await tick();
    bus.push({ type: "session.renamed", data: { sessionID: "s1", title: "Add feature" } });
    await tick();
    expect(updates).toEqual([
      { sessionID: "s2", title: "🧭🤖 Add automation" },
      { sessionID: "s1", title: "🎮✨ Add feature" },
    ]);
  });

  test("ignores renames that arrive outside the window", async () => {
    const { fireTitle, bus, updates } = await setup(
      { renameWindowMs: 30 },
      { directories: { s1: "/root" } },
    );
    await fireTitle({ sessionID: "s1", system: [] });
    await tick(60);
    bus.push({ type: "session.renamed", data: { sessionID: "s1", title: "Fix bug" } });
    await tick();
    expect(updates).toEqual([]);
  });

  test("keeps listening after an update fails for one session", async () => {
    const { fireTitle, bus, updates } = await setup(
      {},
      {
        directories: { s1: "/root", s2: "/root" },
        failUpdateFor: ["s1"],
      },
    );
    await fireTitle({ sessionID: "s1", system: [] });
    await fireTitle({ sessionID: "s2", system: [] });
    bus.push({ type: "session.renamed", data: { sessionID: "s1", title: "Fix bug" } });
    await tick();
    bus.push({ type: "session.renamed", data: { sessionID: "s2", title: "Fix bug" } });
    await tick();
    expect(updates).toEqual([{ sessionID: "s2", title: "🏠🐛 Fix bug" }]);
  });

  test("keeps listening after a session lookup fails", async () => {
    const mock = createMockCtx({ directories: { s1: "/root" } });
    let first = true;
    const realGet = mock.ctx.session.get;
    mock.ctx.session.get = async (arg: { sessionID: string }) => {
      if (first) {
        first = false;
        throw new Error("transient");
      }
      return realGet.call(mock.ctx.session, arg);
    };
    const dispose = await createPlugin().setup(mock.ctx);
    await mock.fireTitle({ sessionID: "s1", system: [] });
    mock.bus.push({ type: "session.renamed", data: { sessionID: "s1", title: "Fix bug" } });
    await tick();
    expect(mock.updates).toEqual([{ sessionID: "s1", title: "🏠🐛 Fix bug" }]);
    dispose();
  });

  test("applies custom project/topic configuration", async () => {
    const { fireTitle, bus, updates } = await setup(
      {
        projects: [["/work", "💼"]],
        topics: [[/deploy/i, "🚀"]],
        defaultProject: "📦",
        defaultTopic: "❓",
      },
      { directories: { s1: "/work/sub" } },
    );
    const system: any[] = [];
    await fireTitle({ sessionID: "s1", system });
    expect(system[0].text).toContain("project emoji 💼");
    bus.push({ type: "session.renamed", data: { sessionID: "s1", title: "Deploy now" } });
    await tick();
    expect(updates).toEqual([{ sessionID: "s1", title: "💼🚀 Deploy now" }]);
  });
});

describe("setup: disposer", () => {
  test("stops processing renames and ignores later title hooks after dispose", async () => {
    const { fireTitle, bus, updates, dispose } = await setup({}, { directories: { s1: "/root" } });
    await fireTitle({ sessionID: "s1", system: [] });
    dispose();
    bus.push({ type: "session.renamed", data: { sessionID: "s1", title: "Fix bug" } });
    await tick();
    expect(updates).toEqual([]);
    // The hook itself must not throw after disposal.
    const system: any[] = [];
    await expect(fireTitle({ sessionID: "s1", system })).resolves.toBeUndefined();
  });

  test("is safe to call more than once", async () => {
    const { dispose } = await setup();
    expect(() => dispose()).not.toThrow();
    expect(() => dispose()).not.toThrow();
  });
});

describe("compiled lookup tables", () => {
  test("compileProjects normalizes prefixes once and reuses the table", () => {
    const projects: [string, string][] = [
      ["/srv/app/", "💼"],
      ["", "❌"],
      ["/srv", "🏢"],
    ];
    const first = compileProjects(projects);
    expect(first).toEqual([
      { prefix: "/srv/app", childPrefix: "/srv/app/", emoji: "💼" },
      { prefix: "/srv", childPrefix: "/srv/", emoji: "🏢" },
    ]);
    expect(compileProjects(projects)).toBe(first);
  });

  test("compileTopics skips non-RegExp rules and reuses the table", () => {
    const rules: any[] = [
      ["not-a-regex", "❌"],
      [/deploy/i, "🚀"],
    ];
    const first = compileTopics(rules);
    expect(first).toHaveLength(1);
    expect(first[0].emoji).toBe("🚀");
    expect(compileTopics(rules)).toBe(first);
  });

  test("compileTopics strips stateful flags so repeated tests are deterministic", () => {
    const rules: [RegExp, string][] = [[/fix/gi, "🐛"]];
    const table = compileTopics(rules);
    expect(table[0].pattern.flags.includes("g")).toBe(false);
    expect(topicEmoji("fix fix", rules)).toBe("🐛");
    expect(topicEmoji("fix fix", rules)).toBe("🐛");
  });

  test("custom project lists with trailing slashes match consistently", () => {
    const projects: [string, string][] = [["/work/", "💼"]];
    expect(projectEmoji("/work", projects)).toBe("💼");
    expect(projectEmoji("/work/", projects)).toBe("💼");
    expect(projectEmoji("/work/sub", projects)).toBe("💼");
    expect(projectEmoji("/workshop", projects)).toBe(DEFAULT_PROJECT);
  });
});

describe("memoized helpers", () => {
  test("emojiRules returns the same text for repeated calls with one project", () => {
    const first = emojiRules("🎮");
    expect(emojiRules("🎮")).toBe(first);
    expect(first).toContain("project emoji 🎮");
  });

  test("emojiRules builds the right text after switching projects and back", () => {
    const a = emojiRules("🎮");
    const b = emojiRules("🧭");
    expect(a).toContain("project emoji 🎮");
    expect(b).toContain("project emoji 🧭");
    expect(emojiRules("🎮")).toBe(a);
  });

  test("topicEmoji with a global-flag rule matches repeatedly", () => {
    const rules: [RegExp, string][] = [[/bug/g, "🐛"]];
    expect(topicEmoji("bug", rules)).toBe("🐛");
    expect(topicEmoji("bug", rules)).toBe("🐛");
    expect(topicEmoji("bug", rules)).toBe("🐛");
  });
});

describe("setup: lookup reuse and pending cleanup", () => {
  test("resolves the session once across title hook and rename", async () => {
    const { fireTitle, bus, updates, getCalls } = await setup(
      {},
      { directories: { s1: "/home/workspace/Projects/QuestCraft" } },
    );
    await fireTitle({ sessionID: "s1", system: [] });
    bus.push({ type: "session.renamed", data: { sessionID: "s1", title: "Fix bug" } });
    await tick();
    expect(getCalls()).toBe(1);
    expect(updates).toEqual([{ sessionID: "s1", title: "🎮🐛 Fix bug" }]);
  });

  test("retries the session lookup on rename when the title hook lookup failed", async () => {
    const mock = createMockCtx({ directories: { s1: "/root" } });
    const realGet = mock.ctx.session.get;
    let calls = 0;
    mock.ctx.session.get = async (arg: { sessionID: string }) => {
      calls += 1;
      if (calls === 1) throw new Error("transient");
      return realGet.call(mock.ctx.session, arg);
    };
    const dispose = await createPlugin().setup(mock.ctx);
    const system: any[] = [];
    await mock.fireTitle({ sessionID: "s1", system });
    expect(system[0].text).toContain(`project emoji ${DEFAULT_PROJECT}`);
    mock.bus.push({ type: "session.renamed", data: { sessionID: "s1", title: "Fix bug" } });
    await tick();
    expect(calls).toBe(2);
    expect(mock.updates).toEqual([{ sessionID: "s1", title: "🏠🐛 Fix bug" }]);
    dispose();
  });

  test("a malformed rename without a title does not consume the pending hook", async () => {
    const { fireTitle, bus, updates } = await setup({}, { directories: { s1: "/root" } });
    await fireTitle({ sessionID: "s1", system: [] });
    bus.push({ type: "session.renamed", data: { sessionID: "s1" } });
    await tick();
    bus.push({ type: "session.renamed", data: { sessionID: "s1", title: "Fix bug" } });
    await tick();
    expect(updates).toEqual([{ sessionID: "s1", title: "🏠🐛 Fix bug" }]);
  });

  test("pending entries from the title hook are pruned when they expire", async () => {
    const { fireTitle, bus, updates } = await setup(
      { renameWindowMs: 30 },
      { directories: { s1: "/root", s2: "/root" } },
    );
    await fireTitle({ sessionID: "s1", system: [] });
    await tick(60);
    // This hook runs prunePending() and drops the expired s1 entry before recording s2.
    await fireTitle({ sessionID: "s2", system: [] });
    bus.push({ type: "session.renamed", data: { sessionID: "s1", title: "Fix bug" } });
    await tick();
    expect(updates).toEqual([]);
    bus.push({ type: "session.renamed", data: { sessionID: "s2", title: "Fix bug" } });
    await tick();
    expect(updates).toEqual([{ sessionID: "s2", title: "🏠🐛 Fix bug" }]);
  });
});
