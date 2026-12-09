import jsonfile from "jsonfile";
import moment from "moment";
import simpleGit from "simple-git";
import random from "random";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

// Always operate on the repo this script lives in, never on the caller's cwd.
const repoDir = dirname(fileURLToPath(import.meta.url));
const dataPath = join(repoDir, "data.json");
const git = simpleGit(repoDir);

/**
 * Picks a realistic commit count for a single active day so all GitHub
 * contribution graph shades are represented naturally.
 */
const pickDailyCommitCount = (isWeekend) => {
  const roll = random.float(0, 1);
  if (isWeekend) {
    if (roll < 0.45) return random.int(1, 2);
    if (roll < 0.85) return random.int(3, 5);
    return random.int(6, 8);
  }
  if (roll < 0.15) return 1;
  if (roll < 0.50) return random.int(2, 3);
  if (roll < 0.85) return random.int(4, 6);
  return random.int(7, 10);
};

/**
 * Generates chronologically ordered commit timestamps across the past `days` days,
 * strictly capped before `now` so no future commits are created.
 */
const buildCommitDates = (days = 365) => {
  const now = moment();
  const maxAllowed = now.clone().subtract(1, "minute");
  const dates = [];

  for (let daysAgo = days - 1; daysAgo >= 0; daysAgo--) {
    const dayStart = now.clone().subtract(daysAgo, "days").startOf("day");
    const dayOfWeek = dayStart.day(); // 0 = Sun, 6 = Sat
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;

    // Keep recent days active and vary activity naturally across the year.
    const activeProbability = daysAgo <= 4 ? 1.0 : isWeekend ? 0.78 : 0.92;
    if (random.float(0, 1) > activeProbability) {
      continue;
    }

    const count = pickDailyCommitCount(isWeekend);
    const maxSeconds =
      daysAgo === 0
        ? Math.max(60, maxAllowed.diff(dayStart, "seconds"))
        : 22 * 3600 + 59 * 60;
    const minSeconds = daysAgo === 0 ? Math.min(8 * 3600, Math.floor(maxSeconds / 2)) : 9 * 3600;

    const offsets = [];
    for (let i = 0; i < count; i++) {
      offsets.push(random.int(minSeconds, Math.max(minSeconds, maxSeconds)));
    }
    offsets.sort((a, b) => a - b);

    let prevSec = -1;
    for (const sec of offsets) {
      const uniqueSec = sec <= prevSec ? prevSec + 1 : sec;
      prevSec = uniqueSec;

      const ts = dayStart.clone().add(uniqueSec, "seconds");
      if (ts.isAfter(maxAllowed)) {
        break;
      }
      dates.push(ts.format());
    }
  }

  return dates;
};

const run = async () => {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const noPush = args.includes("--no-push");
  const daysArg = args.find((a) => a.startsWith("--days="));
  const days = daysArg ? Math.max(1, parseInt(daysArg.split("=")[1], 10) || 365) : 365;

  const dates = buildCommitDates(days);
  console.log(`Planned ${dates.length} commits across the past ${days} days.`);

  if (dryRun) {
    console.log(`First: ${dates[0] ?? "none"} | Last: ${dates[dates.length - 1] ?? "none"}`);
    return;
  }

  try {
    for (let i = 0; i < dates.length; i++) {
      const date = dates[i];
      await jsonfile.writeFile(dataPath, { date, index: i + 1 });
      process.env.GIT_AUTHOR_DATE = date;
      process.env.GIT_COMMITTER_DATE = date;
      await git.commit(date, ["data.json"], { "--date": date });

      if ((i + 1) % 100 === 0 || i + 1 === dates.length) {
        console.log(`Committed ${i + 1}/${dates.length} (${date})`);
      }
    }
  } finally {
    delete process.env.GIT_AUTHOR_DATE;
    delete process.env.GIT_COMMITTER_DATE;
  }

  if (noPush) {
    console.log("Skipped push (--no-push).");
    return;
  }

  const remotes = await git.getRemotes();
  if (!remotes.some((r) => r.name === "origin")) {
    console.log("No 'origin' remote configured; skipping push. Add origin and run `git push -u origin main`.");
    return;
  }

  console.log("Pushing commits to origin...");
  await git.push("origin", "main");
  console.log("Push complete.");
};

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
