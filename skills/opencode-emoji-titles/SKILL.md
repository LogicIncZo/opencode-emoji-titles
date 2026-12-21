---
name: opencode-emoji-titles
description: "Use when installing, customizing, testing, troubleshooting or tuning the opencode-emoji-titles plugin — the OpenCode v2 plugin that gives every session title a project emoji + a topic emoji via a title hook and deterministic rename cleanup."
---

# opencode-emoji-titles

An OpenCode v2 plugin that prefixes session titles with two emojis: a project
emoji resolved from the session directory and a topic emoji resolved from the
title text (`🎮✨ Private beta launch readiness`). It is a single import-free
TypeScript file loaded from `~/.config/opencode/plugins/emoji-titles.ts`.

## When to use this skill

- Install or remove the plugin on a machine running OpenCode v2 (2.5.x/2.6.x).
- Add or reorder project paths and topic regexes for a workspace.
- Verify the plugin is loaded and active.
- Debug a title that got the wrong emojis or no emojis.
- Run the test suite or benchmark before changing the plugin.

## Layout

| Path | What it is |
| --- | --- |
| `src/emoji-titles.ts` | The plugin: default export `createPlugin()` plus named helpers (`projectEmoji`, `topicEmoji`, `hybridTitle`, `splitLeadingEmoji`, `emojiRules`, `compileProjects`, `compileTopics`) |
| `test/emoji-titles.test.ts` | Unit + wiring tests with a mocked OpenCode `ctx` (`bun test`) |
| `bench/emoji-titles.bench.ts` | Micro-benchmark for the hot helpers (`bun run bench`) |
| `docs/hero.html` | Source for the README hero image |

## Install and verify

```bash
mkdir -p ~/.config/opencode/plugins
cp src/emoji-titles.ts ~/.config/opencode/plugins/emoji-titles.ts

# Check the running OpenCode server picked it up (2.6+)
opencode api GET /api/plugin | grep emoji-titles
# Expect: "id":"emoji-titles" ... "source":{"type":"local","path":...} ... "state":{"status":"active"}
```

OpenCode watches `~/.config/opencode/plugins/`; no restart or config entry is
needed. If it is not listed, check the OpenCode log for `loading plugin` lines
and any syntax error for the file.

To make this skill available to OpenCode on a machine:

```bash
mkdir -p ~/.config/opencode/skills/opencode-emoji-titles
cp skills/opencode-emoji-titles/SKILL.md ~/.config/opencode/skills/opencode-emoji-titles/
```

## How it works

- **Title hook**: `ctx.session.hook("title", fn)` pushes a text rule into
  `event.system` telling the title model to start with `<project><topic> `.
  The project emoji comes from the session directory, resolved through the
  compiled prefix table once per session.
- **Rename cleanup**: `ctx.event.subscribe(...)` listens for
  `session.renamed`. For 180 s after a title hook fired for a session, the
  plugin normalizes the leading two emojis (`hybridTitle`) and calls
  `ctx.session.update`. It never removes a correct prefix, adds a missing
  topic emoji, replaces a foreign project emoji, and fixes spacing.
- **Window**: `renameWindowMs` (default `180_000`). Pending sessions expire and
  are pruned on the next title hook; a malformed rename without a title does
  not consume the pending entry.
- **Errors**: hooks and event handlers never throw. A failed session lookup
  during the title hook falls back to `defaultProject` and is retried once on
  the rename event.

## Customize

Edit the arrays at the top of `src/emoji-titles.ts`:

1. `PROJECT_EMOJIS` — `[prefix, emoji]`; first match wins; most specific paths
   go first. Matching is exact or `prefix + "/"` (so `/work` never matches
   `/workshop`). Trailing slashes on prefixes are ignored.
2. `TOPIC_RULES` — `[RegExp, emoji]`; first match wins; use the `i` flag for
   case-insensitive matching. Rules with `g`/`y` flags are normalized to
   stateless regexes when compiled.
3. `DEFAULT_PROJECT` (`📁`), `DEFAULT_TOPIC` (`💬`), `RENAME_WINDOW_MS`
   (`180_000`).

Or call `createPlugin({ projects, topics, defaultProject, defaultTopic, renameWindowMs, id })`
programmatically. Note: custom `topics` only affect deterministic cleanup; the
prompt rule text still lists the built-in topic emojis.

## Test and benchmark

```bash
bun test        # 69 tests
bun run bench   # hot-helper ops/s
```

- Run `bun test` after every change to the tables, helpers or setup wiring.
- If touching `projectEmoji`, `compileProjects`, `compileTopics`, `hybridTitle`
  or the pending map, run `bun run bench` and compare before and after. Do not
  add per-call allocations to the compiled lookup path.
- The test file asserts the plugin source has no top-level imports; keep it
  single-file and import-free so the OpenCode loader can load it.

## Performance notes

- `compileProjects` / `compileTopics` compile prefix cleaning and stateful
  regexes once per options array (WeakMap keyed by array identity). Do not
  re-clean prefixes or clone regexes per call.
- `createPlugin` compiles its tables once per instance and reuses the project
  emoji found by the title hook for the rename event, so a rename costs no
  extra `ctx.session.get`.
- `emojiRules` and the project-base normalization use one-entry caches for
  consecutive repeated projects.

## Troubleshooting

- **Plugin not active**: check the file path (`plugins/emoji-titles.ts`, not
  `plugin/`), syntax, and `opencode api GET /api/plugin`.
- **Title has no emojis**: the model can ignore prompt rules; check that the
  rename event is arriving inside the window and that `ctx.event.subscribe`
  exists. The deterministic cleanup only runs after a title hook fired.
- **Wrong project emoji**: paths are matched by prefix order; move the more
  specific entry higher in `PROJECT_EMOJIS`.
- **No cleanup after 3 minutes**: expected — the rename window has expired;
  `renamed` events are intentionally ignored after that.
