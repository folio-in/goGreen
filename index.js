import jsonfile from "jsonfile";
import moment from "moment";
import simpleGit from "simple-git";
import random from "random";
import { spawn } from "child_process";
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
const pickDailyCommitCount = (isWeekend, minCommits = null, maxCommits = null) => {
  if (minCommits !== null && maxCommits !== null) {
    const lo = Math.min(minCommits, maxCommits);
    const hi = Math.max(minCommits, maxCommits);
    const span = hi - lo;
    const roll = random.float(0, 1);
    // Bias slightly toward medium-high density while keeping all shades visible.
    if (isWeekend) {
      const cap = lo + Math.max(1, Math.floor(span * 0.75));
      return random.int(lo, Math.min(hi, cap));
    }
    if (roll < 0.25) return random.int(lo, lo + Math.floor(span * 0.35));
    if (roll < 0.75) return random.int(lo + Math.floor(span * 0.25), lo + Math.floor(span * 0.75));
    return random.int(lo + Math.floor(span * 0.65), hi);
  }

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
 * Generates chronologically ordered commit timestamps across `[from..to]` (or
 * the past `days` days), strictly capped before `now` so no future commits are created.
 */
const buildCommitDates = ({
  days = 365,
  from = null,
  to = null,
  full = false,
  existingDays = null,
  minCommits = null,
  maxCommits = null,
} = {}) => {
  const now = moment();
  const maxAllowed = now.clone().subtract(1, "minute");
  const startDay = from
    ? moment(from, "YYYY-MM-DD", true).startOf("day")
    : now.clone().subtract(days - 1, "days").startOf("day");
  const endDay = to
    ? moment(to, "YYYY-MM-DD", true).startOf("day")
    : now.clone().startOf("day");

  if (!startDay.isValid() || !endDay.isValid() || startDay.isAfter(endDay)) {
    throw new Error(`Invalid date range: from=${from ?? "auto"} to=${to ?? "auto"}`);
  }

  const endsToday = endDay.isSame(now, "day");
  const dates = [];

  for (let dayStart = startDay.clone(); !dayStart.isAfter(endDay); dayStart.add(1, "days")) {
    const dayKey = dayStart.format("YYYY-MM-DD");
    if (existingDays && existingDays.has(dayKey)) {
      continue;
    }

    const dayOfWeek = dayStart.day(); // 0 = Sun, 6 = Sat
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
    const isToday = dayStart.isSame(now, "day");
    const daysToToday = now.clone().startOf("day").diff(dayStart, "days");

    // Keep recent days active and vary activity naturally across the year.
    const activeProbability =
      full || existingDays || (endsToday && daysToToday >= 0 && daysToToday <= 4)
        ? 1.0
        : isWeekend
          ? 0.78
          : 0.92;
    if (random.float(0, 1) > activeProbability) {
      continue;
    }

    const count = pickDailyCommitCount(isWeekend, minCommits, maxCommits);
    const maxSeconds = isToday
      ? Math.max(60, maxAllowed.diff(dayStart, "seconds"))
      : 22 * 3600 + 59 * 60;
    const minSeconds = isToday ? Math.min(8 * 3600, Math.floor(maxSeconds / 2)) : 9 * 3600;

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

const PIXEL_FONT = {
  A: [".##.", "#..#", "####", "#..#", "#..#"],
  L: ["#..", "#..", "#..", "#..", "###"],
  I: ["###", ".#.", ".#.", ".#.", "###"],
  K: ["#..#", "#.#.", "##..", "#.#.", "#..#"],
  H: ["#..#", "#..#", "####", "#..#", "#..#"],
  N: ["#..#", "##.#", "#.##", "#..#", "#..#"],
  "<": ["..#", ".#.", "#..", ".#.", "..#"],
  "/": ["..#", "..#", ".#.", "#..", "#.."],
  ">": ["#..", ".#.", "..#", ".#.", "#.."],
};

/**
 * Generates commit timestamps painting `< ALIKHAN />` with an aesthetic
 * developer circuit border across the 2025 contribution grid.
 */
const build2025ArtDates = () => {
  const grid = Array.from({ length: 7 }, () => Array(53).fill(0));

  for (let c = 3; c <= 49; c += 2) {
    grid[0][c] = 1;
    grid[6][c] = 1;
  }
  grid[0][26] = 2;
  grid[6][26] = 2;

  grid[0][1] = 2; grid[0][2] = 1;
  grid[1][1] = 2;
  grid[3][0] = 1;
  grid[5][1] = 2;
  grid[6][1] = 2; grid[6][2] = 1;

  grid[0][50] = 1; grid[0][51] = 2;
  grid[1][51] = 2;
  grid[3][52] = 1;
  grid[5][51] = 2;
  grid[6][50] = 1; grid[6][51] = 2;

  const placeGlyph = (ch, startCol, level) => {
    const glyph = PIXEL_FONT[ch];
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < glyph[r].length; c++) {
        if (glyph[r][c] === "#") {
          grid[r + 1][startCol + c] = level;
        }
      }
    }
    return startCol + glyph[0].length;
  };

  let col = 4;
  col = placeGlyph("<", col, 2) + 2;
  for (const ch of "ALIKHAN") {
    col = placeGlyph(ch, col, 4) + 1;
  }
  col = placeGlyph("/", col, 2) + 1;
  placeGlyph(">", col, 2);

  const weights = { 0: 0, 1: 1, 2: 5, 4: 11 };
  const origin = moment("2024-12-29", "YYYY-MM-DD", true).startOf("day");
  const dates = [];

  for (let c = 0; c < 53; c++) {
    for (let r = 0; r < 7; r++) {
      const dayStart = origin.clone().add(c * 7 + r, "days");
      if (dayStart.year() !== 2025) continue;
      const count = weights[grid[r][c]] ?? 0;
      for (let i = 0; i < count; i++) {
        dates.push(dayStart.clone().add(10 * 3600 + i * 600, "seconds").format());
      }
    }
  }

  return dates;
};

/**
 * Imports all planned commits quickly via `git fast-import` and syncs the working tree.
 */
const fastImportCommits = async (dates) => {
  if (dates.length === 0) return;

  const nameCfg = await git.getConfig("user.name");
  const emailCfg = await git.getConfig("user.email");
  const authorName = (nameCfg?.value || "Ali").trim();
  const authorEmail = (emailCfg?.value || "alikhan.resume58@gmail.com").trim();
  const branch = (await git.revparse(["--abbrev-ref", "HEAD"])).trim() || "main";

  await new Promise((resolve, reject) => {
    const child = spawn("git", ["fast-import", "--quiet"], {
      cwd: repoDir,
      stdio: ["pipe", "inherit", "inherit"],
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`git fast-import exited with code ${code}`));
    });

    for (let i = 0; i < dates.length; i++) {
      const date = dates[i];
      const gitTime = moment(date).format("X ZZ");
      const msgBuf = Buffer.from(date, "utf8");
      const dataBuf = Buffer.from(JSON.stringify({ date, index: i + 1 }), "utf8");

      let header = `commit refs/heads/${branch}\n`;
      header += `mark :${i + 1}\n`;
      header += `author ${authorName} <${authorEmail}> ${gitTime}\n`;
      header += `committer ${authorName} <${authorEmail}> ${gitTime}\n`;
      header += `data ${msgBuf.length}\n`;
      child.stdin.write(header);
      child.stdin.write(msgBuf);
      child.stdin.write("\n");
      if (i === 0) {
        child.stdin.write(`from refs/heads/${branch}^0\n`);
      }
      child.stdin.write(`M 100644 inline data.json\ndata ${dataBuf.length}\n`);
      child.stdin.write(dataBuf);
      child.stdin.write("\n");
    }
    child.stdin.end();
  });

  await git.reset(["--hard", "HEAD"]);
  console.log(`Fast-imported ${dates.length} commits (${dates[0]} .. ${dates[dates.length - 1]}).`);
};

const run = async () => {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const noPush = args.includes("--no-push");
  const full = args.includes("--full");
  const fast = args.includes("--fast");
  const art2025 = args.includes("--art-2025");
  const fillMissing = args.includes("--fill-missing");
  const getArgVal = (prefix) => {
    const match = args.find((a) => a.startsWith(prefix));
    return match ? match.slice(prefix.length) : null;
  };
  const daysRaw = getArgVal("--days=");
  const minRaw = getArgVal("--min=");
  const maxRaw = getArgVal("--max=");
  const days = daysRaw ? Math.max(1, parseInt(daysRaw, 10) || 365) : 365;
  const from = getArgVal("--from=");
  const to = getArgVal("--to=");
  const minCommits = minRaw !== null ? Math.max(1, parseInt(minRaw, 10) || 1) : null;
  const maxCommits = maxRaw !== null ? Math.max(1, parseInt(maxRaw, 10) || 1) : null;

  let existingDays = null;
  if (fillMissing && !art2025) {
    const emailCfg = await git.getConfig("user.email");
    const logArgs = ["log", "--format=%ad", "--date=short"];
    if (emailCfg?.value) {
      logArgs.push(`--author=${emailCfg.value}`);
    }
    const raw = await git.raw(logArgs);
    existingDays = new Set(raw.split(/\r?\n/).filter(Boolean));
  }

  const dates = art2025
    ? build2025ArtDates()
    : buildCommitDates({ days, from, to, full, existingDays, minCommits, maxCommits });
  const rangeLabel = art2025
    ? "2025 custom < ALIKHAN /> art"
    : from || to
      ? `${from ?? "start"} to ${to ?? "today"}`
      : `past ${days} days`;
  console.log(`Planned ${dates.length} commits across ${rangeLabel}.`);

  if (dryRun) {
    console.log(`First: ${dates[0] ?? "none"} | Last: ${dates[dates.length - 1] ?? "none"}`);
    return;
  }

  if (fast) {
    await fastImportCommits(dates);
  } else {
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
