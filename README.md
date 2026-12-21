# opencode-emoji-titles

[![test](https://github.com/LogicIncZo/opencode-emoji-titles/actions/workflows/test.yml/badge.svg)](https://github.com/LogicIncZo/opencode-emoji-titles/actions/workflows/test.yml)
[![Release](https://img.shields.io/github/v/release/LogicIncZo/opencode-emoji-titles)](https://github.com/LogicIncZo/opencode-emoji-titles/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![Bun](https://img.shields.io/badge/runtime-bun-f472b6?logo=bun&logoColor=white)
![deps](https://img.shields.io/badge/dependencies-zero-brightgreen)
![OpenCode v2](https://img.shields.io/badge/OpenCode-v2-7c3aed)
![tests](https://img.shields.io/badge/tests-69%20passing-brightgreen)

![opencode-emoji-titles — two emojis on every OpenCode session title](docs/hero.png)

An [OpenCode](https://opencode.ai) v2 plugin that gives every session title two
emojis: a **project emoji** chosen from the session directory, followed by a
**topic emoji** chosen from the title text.

```text
🎮✨ Private beta launch readiness
🧭🐛 Fix login redirect bug
🔍⚙️ Audit server config update
```

Titles are shaped in two complementary ways:

1. **Prompt instruction (title hook)** — when OpenCode asks the model to generate a
   session title, the plugin appends a text rule that tells it to start with the
   project emoji and one topic emoji.
2. **Deterministic cleanup (`session.renamed`)** — after a title hook fired for a
   session, the plugin watches the rename event for 180 seconds and fixes the
   leading emojis itself (adds missing emojis, replaces a wrong project emoji, and
   normalizes spacing). After the window it stays out of the way.

## Installation

The plugin is a single import-free TypeScript file, loaded by OpenCode's v2
plugin loader from the user plugin directory:

```bash
mkdir -p ~/.config/opencode/plugins
cp src/emoji-titles.ts ~/.config/opencode/plugins/emoji-titles.ts
```

OpenCode discovers and hot-loads `~/.config/opencode/plugins/*.ts`; no restart or
config entry is needed. Check that it is active (OpenCode 2.6+):

```bash
opencode api GET /api/plugin | grep emoji-titles
```

Expected: a `local` plugin with `id` `emoji-titles` and status `active`. The same
file also loads on OpenCode 2.5.x.

### Agent skill

The repo ships an OpenCode skill in `skills/opencode-emoji-titles/SKILL.md` for
agents that install, customize, test or debug the plugin:

```bash
mkdir -p ~/.config/opencode/skills/opencode-emoji-titles
cp skills/opencode-emoji-titles/SKILL.md ~/.config/opencode/skills/opencode-emoji-titles/
```

## Configuration

Defaults live at the top of `src/emoji-titles.ts`:

- `PROJECT_EMOJIS` — `[path prefix, emoji]` pairs. The first matching prefix wins,
  so put specific paths before their parents. A path matches when it equals the
  prefix or starts with `prefix + "/"`.
- `TOPIC_RULES` — `[RegExp, emoji]` rules matched against the title. The first
  matching rule wins; matching is case-insensitive (the rules use the `i` flag).
- `DEFAULT_PROJECT` (`📁`) and `DEFAULT_TOPIC` (`💬`) are used when nothing matches.

Edit the lists in the installed file to tune them for your own machines, or build
an instance programmatically:

```ts
import { createPlugin } from "./emoji-titles.ts";

const myPlugin = createPlugin({
  projects: [
    ["/srv/app", "💼"],
    ["/srv", "🏢"],
  ],
  topics: [[/deploy/i, "🚀"]],
  defaultProject: "📦",
  defaultTopic: "❓",
  renameWindowMs: 180_000,
});
```

The default export (`createPlugin()` with no options) is what OpenCode loads.
Note that custom `topics` affect the deterministic cleanup only; the prompt
instruction sent to the title model still lists the built-in topic choices.

### Behavior notes

- The deterministic cleanup is idempotent: a title that already starts with the
  project emoji and a topic emoji is left untouched.
- Project emojis with a variation selector (for example `🛣️`) are compared on
  their base codepoint so a title starting with the same emoji without the
  selector is still recognized.
- A title that is only whitespace is returned unchanged; a title that is only the
  project emoji becomes `project + default topic` without a trailing space.
- Hooks and event handlers never throw; a failed session lookup or update is
  swallowed and the listener keeps running.
- The built-in project list includes the author's paths (`/home/workspace`,
  `/root`, `/home/logic`) — replace them with your own.

## Performance

The plugin sits on the title-generation and rename hot paths, so lookups are
prepared once instead of per event:

- **Compiled tables** — `PROJECT_EMOJIS` / `TOPIC_RULES` are compiled once per
  options array (WeakMap keyed): prefixes are cleaned and stored with their
  `prefix + "/"` form, and regexes with `g`/`y` flags are normalized to stateless
  regexes. `projectEmoji` is roughly 4–5× faster than cleaning prefixes per call
  in the benchmark.
- **One session lookup per title** — the project emoji resolved by the title
  hook is carried in the pending entry to the rename event, so a rename costs no
  extra `ctx.session.get` while a successful lookup exists. If the hook lookup
  failed, its value stays `null` and the rename retries once.
- **One-entry caches** — the prompt rule text (`emojiRules`) and project base
  emoji normalization are cached for consecutive calls with the same project.
- **Bounded bookkeeping** — expired pending sessions are pruned on the next
  title hook instead of growing the map.

Run the micro-benchmark (no dependencies):

```bash
bun run bench
```

## Development

Requires [Bun](https://bun.sh). No dependencies to install.

```bash
bun test
```

The test suite (69 tests, 150 assertions) covers:

- pure helpers: `projectEmoji` (exact, nested, trailing slash, sibling prefix
  collisions, ordering, custom lists, empty prefixes), `topicEmoji` (one case per
  built-in rule, precedence, custom rules), `splitLeadingEmoji`,
  `hybridTitle` (missing/foreign/partial/canonical emojis, variation selectors,
  spacing, empty titles, custom rules) and `emojiRules`;
- compiled tables: prefix normalization, table reuse, non-RegExp rules skipped,
  stateful `g`/`y` regex flags stripped, trailing-slash consistency;
- memoized helpers and lookup reuse: title hook + rename resolves the session
  once, failed hook lookups retry on rename, a title-less rename does not
  consume the pending hook, expired pending entries are pruned;
- plugin wiring with a mocked OpenCode context: title hook registration, rule
  injection, default fallbacks on lookup failure, malformed events, rename
  normalization, one-shot per-session handling, multi-session tracking, the
  180 s window, resilience to failed updates and lookups, custom configuration,
  and the disposer;
- the single-file loader constraint: the plugin source has no top-level imports.

CI runs `bun test` on pushes to `main` and on pull requests.

## Compatibility

Written against the OpenCode v2 plugin API (`ctx.session.hook`,
`ctx.event.subscribe`, `ctx.session.get`, `ctx.session.update`). Verified loading
as an active local plugin on OpenCode 2.5.1 and 2.6.6.

## License

MIT — see [LICENSE](LICENSE).
