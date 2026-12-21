// Micro-benchmark for the hot helpers. Run with: bun run bench
import {
  emojiRules,
  hybridTitle,
  projectEmoji,
  splitLeadingEmoji,
  topicEmoji,
  DEFAULT_PROJECT,
  DEFAULT_TOPIC,
  PROJECT_EMOJIS,
  TOPIC_RULES,
} from "../src/emoji-titles.ts";

// Accumulate results so the JIT cannot discard the calls as dead code.
let sink = 0;

function bench(name: string, fn: () => unknown, iterations = 300_000) {
  for (let i = 0; i < 20_000; i++) sink += String(fn()).length;

  const times: number[] = [];
  for (let round = 0; round < 5; round++) {
    const start = performance.now();
    let local = 0;
    for (let i = 0; i < iterations; i++) local += String(fn()).length;
    sink += local;
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  const medianMs = times[Math.floor(times.length / 2)];
  const opsPerSec = (iterations / medianMs) * 1000;
  console.log(
    `${name.padEnd(28)} ${Math.round(opsPerSec).toLocaleString("en-US").padStart(14)} ops/s  (${medianMs.toFixed(1)} ms / ${iterations})`,
  );
}

const directory = "/home/workspace/Projects/QuestCraft/app/src";
const title = "Fix login redirect bug";

bench("projectEmoji", () => projectEmoji(directory, PROJECT_EMOJIS, DEFAULT_PROJECT));
bench("topicEmoji", () => topicEmoji(title, TOPIC_RULES, DEFAULT_TOPIC));
bench("splitLeadingEmoji", () => splitLeadingEmoji("🧭🐛 Fix login bug"), 500_000);
bench("hybridTitle", () => hybridTitle(title, "🧭"));
bench("emojiRules", () => emojiRules("🧭"), 500_000);

if (sink < 0) console.log("unreachable", sink);
