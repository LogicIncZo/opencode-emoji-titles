// Hybrid project + topic emoji for OpenCode session titles.
// Import-free on purpose: the OpenCode v2 plugin loader resolves modules from
// its own root, so a bare `@opencode/plugin` import fails to resolve from a
// local plugin file.

export type ProjectEntry = [prefix: string, emoji: string];
export type TopicRule = [pattern: RegExp, emoji: string];

export interface EmojiTitlesOptions {
  /** Plugin id. Defaults to "emoji-titles". */
  id?: string;
  /** [path prefix, emoji] pairs. First matching prefix wins; put specific paths before parents. */
  projects?: ProjectEntry[];
  /** [pattern, emoji] rules. First matching rule wins. */
  topics?: TopicRule[];
  /** Emoji used when no project prefix matches. */
  defaultProject?: string;
  /** Emoji used when no topic rule matches. */
  defaultTopic?: string;
  /** How long after a title hook a `session.renamed` event is still normalized. */
  renameWindowMs?: number;
}

export type CompiledProject = { prefix: string; childPrefix: string; emoji: string };
export type CompiledTopic = { pattern: RegExp; emoji: string };

export const PROJECT_EMOJIS: ProjectEntry[] = [
  ["/home/workspace/Projects/QuestCraft", "🎮"],
  ["/home/workspace/Projects/spec-widgets", "📱"],
  ["/home/workspace/Projects/google-play-api", "🏪"],
  ["/home/workspace/Projects/google-play-reviews-dashboard", "📊"],
  ["/home/workspace/Projects/agristack-farmers-voice", "🌾"],
  ["/home/workspace/Projects/tollplaza-images", "🛣️"],
  ["/home/workspace/Projects/llm-wordsearch", "🔤"],
  ["/home/workspace/Projects", "📁"],
  ["/home/workspace/Narasimha", "🛡️"],
  ["/root/TNGazette", "📰"],
  ["/root/zo-management", "🧭"],
  ["/root/computer-management", "🛠️"],
  ["/root/.config/opencode", "🔧"],
  ["/home/logic/.config/opencode", "🔧"],
  ["/root/.config/openchamber", "🗂️"],
  ["/tmp/opencode", "🧪"],
  ["/tmp/verify-opencode", "🧪"],
  ["/home/workspace", "🏠"],
  ["/root", "🏠"],
  ["/home/logic", "🏠"],
  ["/tmp", "🧪"],
];

export const TOPIC_RULES: TopicRule[] = [
  [/eval|test|verify|verification|acceptance/i, "🧪"],
  [/video|demo|hyperframes|reel|clip|caption|media/i, "🎬"],
  [/dashboard|reviews?|analytics|data|report|stats|pricing/i, "📊"],
  [/bug|fix|error|fail|crash|blocker|broken|issue|regression/i, "🐛"],
  [/release|deploy|launch|milestone|version|pull request|\bpr\b/i, "🚀"],
  [/research|investigat|audit|sweep|probe|finding|target|certificate|analysis|lookup/i, "🔍"],
  [/config|install|setup|reinstall|server|update|tooling|\bcli\b|\btui\b|secret|provider|settings/i, "⚙️"],
  [/spec|widget|feature|build|design|improve|plan|redesign|backend|frontend/i, "✨"],
  [/automation|agent|scheduled|feed/i, "🤖"],
];

export const DEFAULT_TOPIC = "💬";
export const DEFAULT_PROJECT = "📁";
export const RENAME_WINDOW_MS = 180_000;

// ---------------------------------------------------------------------------
// Compiled lookup tables
//
// The plugin runs on every title and every rename, so the prefix list and the
// topic regexes are compiled once per options array (WeakMap keyed, so the
// cache dies with the array) instead of being cleaned and scanned from scratch
// on each call.
// ---------------------------------------------------------------------------

const projectTableCache = new WeakMap<ProjectEntry[], CompiledProject[]>();
const topicTableCache = new WeakMap<TopicRule[], CompiledTopic[]>();

function cleanDir(dir: unknown): string {
  const value = typeof dir === "string" ? dir : String(dir || "");
  if (!value.endsWith("/")) return value;
  return value.replace(/\/+$/, "");
}

export function compileProjects(projects: ProjectEntry[] = PROJECT_EMOJIS): CompiledProject[] {
  const cached = projectTableCache.get(projects);
  if (cached) return cached;
  const table: CompiledProject[] = [];
  for (const [prefix, emoji] of projects) {
    const clean = cleanDir(prefix);
    if (!clean) continue;
    table.push({ prefix: clean, childPrefix: clean + "/", emoji });
  }
  projectTableCache.set(projects, table);
  return table;
}

export function compileTopics(rules: TopicRule[] = TOPIC_RULES): CompiledTopic[] {
  const cached = topicTableCache.get(rules);
  if (cached) return cached;
  const table: CompiledTopic[] = [];
  for (const [pattern, emoji] of rules) {
    if (!(pattern instanceof RegExp)) continue;
    // Normalize stateful flags (g/y) into a stateless regex so repeated .test()
    // calls are deterministic.
    const stateless = /[gy]/.test(pattern.flags)
      ? new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, ""))
      : pattern;
    table.push({ pattern: stateless, emoji });
  }
  topicTableCache.set(rules, table);
  return table;
}

function lookupProject(dir: string, table: CompiledProject[], fallback: string): string {
  if (!dir) return fallback;
  for (let i = 0; i < table.length; i++) {
    const entry = table[i];
    if (dir === entry.prefix || dir.startsWith(entry.childPrefix)) return entry.emoji;
  }
  return fallback;
}

function lookupTopic(text: string, table: CompiledTopic[], fallback: string): string {
  for (let i = 0; i < table.length; i++) {
    const entry = table[i];
    if (entry.pattern.test(text)) return entry.emoji;
  }
  return fallback;
}

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

let defaultProjectsTable: CompiledProject[] | null = null;
let defaultTopicsTable: CompiledTopic[] | null = null;

function defaultProjectTable(): CompiledProject[] {
  return (defaultProjectsTable ??= compileProjects(PROJECT_EMOJIS));
}

function defaultTopicTable(): CompiledTopic[] {
  return (defaultTopicsTable ??= compileTopics(TOPIC_RULES));
}

export function projectEmoji(
  directory: unknown,
  projects: ProjectEntry[] = PROJECT_EMOJIS,
  fallback: string = DEFAULT_PROJECT,
): string {
  const table = projects === PROJECT_EMOJIS ? defaultProjectTable() : compileProjects(projects);
  return lookupProject(cleanDir(directory), table, fallback);
}

export function topicEmoji(
  text: unknown,
  rules: TopicRule[] = TOPIC_RULES,
  fallback: string = DEFAULT_TOPIC,
): string {
  const value = typeof text === "string" ? text : String(text || "");
  const table = rules === TOPIC_RULES ? defaultTopicTable() : compileTopics(rules);
  return lookupTopic(value, table, fallback);
}

const LEADING_EMOJI_RE = /^(\p{Extended_Pictographic})\uFE0F?/u;

export function splitLeadingEmoji(
  text: unknown,
): { base: string; raw: string; rest: string } | null {
  const value = String(text || "");
  const m = value ? LEADING_EMOJI_RE.exec(value) : null;
  if (!m) return null;
  const raw = m[0];
  return { base: m[1], raw, rest: value.slice(raw.length) };
}

// The rule text only depends on the project emoji and consecutive calls almost
// always use the same project, so a one-entry cache avoids rebuilding the
// template on every title hook.
let lastRulesProject = "";
let lastRulesText = "";

export function emojiRules(project: string): string {
  const key = String(project ?? "");
  if (key === lastRulesProject && lastRulesText) return lastRulesText;
  const text =
    `Always begin every title with exactly two emojis followed by one space, in this exact order: ` +
    `first the project emoji ${key}, then one topic emoji from this list: ` +
    `🐛 fix/bug/blocker, ✨ feature/spec/build, 🎬 video/media, 📊 data/reviews/dashboard, ` +
    `🚀 release/deploy, 🔍 research/investigation/audit, ⚙️ config/ops/tooling, ` +
    `🧪 eval/test/verification, 🤖 automation/agent, 💬 general/greeting. ` +
    `Do not use any other emoji, do not put a space between the two emojis, and never omit them. ` +
    `Example: "${key}✨ Private beta launch readiness".`;
  lastRulesProject = key;
  lastRulesText = text;
  return text;
}

let lastBaseProject = "";
let lastBaseValue = "";

function projectBaseOf(project: string): string {
  if (project === lastBaseProject && lastBaseValue) return lastBaseValue;
  const base = project.replace(/\uFE0F/g, "");
  lastBaseProject = project;
  lastBaseValue = base;
  return base;
}

function hybridTitleWithTable(
  title: string,
  project: string,
  topics: CompiledTopic[],
  fallbackTopic: string,
): string {
  const current = String(title || "");
  if (!current.trim()) return current;

  const lead = splitLeadingEmoji(current);
  if (!lead) {
    return `${project}${lookupTopic(current, topics, fallbackTopic)} ${current}`;
  }

  if (lead.base !== projectBaseOf(project)) {
    return `${project}${current}`;
  }

  const trimmedRest = lead.rest.trimStart();
  const second = splitLeadingEmoji(trimmedRest);
  if (!second) {
    if (!trimmedRest) return `${project}${fallbackTopic}`;
    return `${project}${lookupTopic(trimmedRest, topics, fallbackTopic)} ${trimmedRest}`;
  }

  const rest = second.rest.trimStart();
  return `${project}${second.raw}${rest ? ` ${rest}` : ""}`;
}

export function hybridTitle(
  title: string,
  project: string,
  rules: TopicRule[] = TOPIC_RULES,
  fallbackTopic: string = DEFAULT_TOPIC,
): string {
  const table = rules === TOPIC_RULES ? defaultTopicTable() : compileTopics(rules);
  return hybridTitleWithTable(title, project, table, fallbackTopic);
}

// ---------------------------------------------------------------------------
// Plugin
// ---------------------------------------------------------------------------

export function createPlugin(options: EmojiTitlesOptions = {}) {
  // Compile once per plugin instance; the hot paths below never rebuild tables.
  const projectsTable = compileProjects(options.projects ?? PROJECT_EMOJIS);
  const topicsTable = compileTopics(options.topics ?? TOPIC_RULES);
  const defaultProject = options.defaultProject ?? DEFAULT_PROJECT;
  const defaultTopic = options.defaultTopic ?? DEFAULT_TOPIC;
  const renameWindowMs = options.renameWindowMs ?? RENAME_WINDOW_MS;

  return {
    id: options.id ?? "emoji-titles",
    async setup(ctx: any) {
      // Pending title hooks keyed by session. `project` remembers the directory
      // lookup done by the title hook so the rename event does not repeat it;
      // it stays null when the lookup failed so the rename can retry once.
      const pending = new Map<string, { sentAt: number; project: string | null }>();
      const controller = new AbortController();

      const prunePending = () => {
        const cutoff = Date.now() - renameWindowMs;
        for (const [sessionID, entry] of pending) {
          if (entry.sentAt <= cutoff) pending.delete(sessionID);
        }
      };

      const resolveProject = async (sessionID: string): Promise<string | null> => {
        try {
          const info = await ctx.session.get({ sessionID });
          return lookupProject(
            cleanDir(info && info.location && info.location.directory),
            projectsTable,
            defaultProject,
          );
        } catch {
          return null;
        }
      };

      await ctx.session.hook("title", async (event: any) => {
        try {
          if (!event || !event.sessionID || !Array.isArray(event.system)) return;
          prunePending();
          pending.set(event.sessionID, { sentAt: Date.now(), project: null });
          const project = await resolveProject(event.sessionID);
          const entry = pending.get(event.sessionID);
          if (entry) entry.project = project;
          event.system.push({ type: "text", text: emojiRules(project ?? defaultProject) });
        } catch {
          // Never throw from a hook.
        }
      });

      if (ctx.event && typeof ctx.event.subscribe === "function") {
        (async () => {
          try {
            for await (const ev of ctx.event.subscribe({ signal: controller.signal })) {
              try {
                if (!ev || ev.type !== "session.renamed") continue;
                const sessionID = ev.data && ev.data.sessionID;
                const title = ev.data && ev.data.title;
                if (!sessionID) continue;
                const entry = pending.get(sessionID);
                if (!entry) continue;
                if (!title) continue;
                pending.delete(sessionID);
                if (Date.now() - entry.sentAt > renameWindowMs) continue;
                const project = entry.project ?? (await resolveProject(sessionID)) ?? defaultProject;
                const next = hybridTitleWithTable(title, project, topicsTable, defaultTopic);
                if (next && next !== title) {
                  await ctx.session.update({ sessionID, title: next });
                }
              } catch {
                // Keep listening; a single bad event must not stop the plugin.
              }
            }
          } catch {
            // Stream ended or plugin unloading.
          }
        })();
      }

      return () => {
        try {
          controller.abort();
        } catch {}
        pending.clear();
      };
    },
  };
}

export default createPlugin();
