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

function cleanDir(dir: unknown): string {
  return String(dir || "").replace(/\/+$/, "");
}

export function projectEmoji(
  directory: unknown,
  projects: ProjectEntry[] = PROJECT_EMOJIS,
  fallback: string = DEFAULT_PROJECT,
): string {
  const dir = cleanDir(directory);
  if (!dir) return fallback;
  for (const [prefix, emoji] of projects) {
    const p = cleanDir(prefix);
    if (!p) continue;
    if (dir === p || dir.startsWith(p + "/")) return emoji;
  }
  return fallback;
}

export function topicEmoji(
  text: unknown,
  rules: TopicRule[] = TOPIC_RULES,
  fallback: string = DEFAULT_TOPIC,
): string {
  const value = String(text || "");
  for (const [re, emoji] of rules) {
    if (re.test(value)) return emoji;
  }
  return fallback;
}

export function splitLeadingEmoji(
  text: unknown,
): { base: string; raw: string; rest: string } | null {
  const value = String(text || "");
  const m = value.match(/^(\p{Extended_Pictographic})\uFE0F?/u);
  if (!m) return null;
  return { base: m[1], raw: m[0], rest: value.slice(m[0].length) };
}

export function emojiRules(project: string): string {
  return (
    `Always begin every title with exactly two emojis followed by one space, in this exact order: ` +
    `first the project emoji ${project}, then one topic emoji from this list: ` +
    `🐛 fix/bug/blocker, ✨ feature/spec/build, 🎬 video/media, 📊 data/reviews/dashboard, ` +
    `🚀 release/deploy, 🔍 research/investigation/audit, ⚙️ config/ops/tooling, ` +
    `🧪 eval/test/verification, 🤖 automation/agent, 💬 general/greeting. ` +
    `Do not use any other emoji, do not put a space between the two emojis, and never omit them. ` +
    `Example: "${project}✨ Private beta launch readiness".`
  );
}

export function hybridTitle(
  title: string,
  project: string,
  rules: TopicRule[] = TOPIC_RULES,
  fallbackTopic: string = DEFAULT_TOPIC,
): string {
  const current = String(title || "");
  if (!current.trim()) return current;

  const lead = splitLeadingEmoji(current);
  const projectBase = project.replace(/\uFE0F/g, "");

  if (!lead) {
    return `${project}${topicEmoji(current, rules, fallbackTopic)} ${current}`;
  }

  if (lead.base !== projectBase) {
    return `${project}${current}`;
  }

  const trimmedRest = lead.rest.trimStart();
  const second = splitLeadingEmoji(trimmedRest);
  if (!second) {
    if (!trimmedRest) return `${project}${fallbackTopic}`;
    return `${project}${topicEmoji(trimmedRest, rules, fallbackTopic)} ${trimmedRest}`;
  }

  const rest = second.rest.trimStart();
  return `${project}${second.raw}${rest ? ` ${rest}` : ""}`;
}

export function createPlugin(options: EmojiTitlesOptions = {}) {
  const projects = options.projects ?? PROJECT_EMOJIS;
  const topics = options.topics ?? TOPIC_RULES;
  const defaultProject = options.defaultProject ?? DEFAULT_PROJECT;
  const defaultTopic = options.defaultTopic ?? DEFAULT_TOPIC;
  const renameWindowMs = options.renameWindowMs ?? RENAME_WINDOW_MS;

  return {
    id: options.id ?? "emoji-titles",
    async setup(ctx: any) {
      const pending = new Map<string, number>();
      const controller = new AbortController();

      const prunePending = () => {
        const cutoff = Date.now() - renameWindowMs;
        for (const [sessionID, at] of pending) {
          if (at <= cutoff) pending.delete(sessionID);
        }
      };

      const resolveProject = async (sessionID: string): Promise<string> => {
        try {
          const info = await ctx.session.get({ sessionID });
          return projectEmoji(info && info.location && info.location.directory, projects, defaultProject);
        } catch {
          return defaultProject;
        }
      };

      await ctx.session.hook("title", async (event: any) => {
        try {
          if (!event || !event.sessionID || !Array.isArray(event.system)) return;
          prunePending();
          pending.set(event.sessionID, Date.now());
          const project = await resolveProject(event.sessionID);
          event.system.push({ type: "text", text: emojiRules(project) });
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
                const sent = sessionID && pending.get(sessionID);
                if (!sent) continue;
                pending.delete(sessionID);
                if (!sessionID || !title) continue;
                if (Date.now() - sent > renameWindowMs) continue;
                const project = await resolveProject(sessionID);
                const next = hybridTitle(title, project, topics, defaultTopic);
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
