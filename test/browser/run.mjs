#!/usr/bin/env node
// The browser tier's runner: `npm run test:browser -- [--doctor | --clean | --list] [--case <id>]... [--look <look>]
// [--file <name>]... [--run <id>] [--all]`.
//
// Every case starts Pi Roam's real server and a headless Chromium of its own (`test/browser/*.test.ts`, through
// `node:test`). This runner gives each run a directory of its own for its evidence and its temporary files, and sees
// that nothing the run started outlives it.
//
//   (default)   runs the cases, all or the selected ones, and writes the evidence under
//               <tmpdir>/pi-roam-paste-evidence/verify/<run>/, outside the repository
//   --doctor    says whether this machine can run the tier, and names interrupted runs (reads only)
//   --list      prints the case ids the test files declare (reads only)
//   --clean     ends what an interrupted run left: its processes and its temporary files. Its evidence stays.
//
// `--case <id>` selects the cases whose id starts with it (repeatable), `--look desktop|phone` the look, `--file
// <name>` one test file (`unfold`); `--run <id>` and `--all` say which runs `--clean` takes (the latest by default).

import { spawnSync } from "node:child_process";
import {
	appendFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { run } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
/** Where runs keep their evidence: outside the repository, since a Pi watching the plugin's folder marks it changed on any write. */
const VERIFY = join(tmpdir(), "pi-roam-paste-evidence", "verify");
const TEST_DIR = join(ROOT, "test", "browser");
const CASE_TIMEOUT_MS = 120_000;
/** The heap each test process gets: a runaway case must not take the machine down. */
const HEAP_MB = 4096;
const MIN_NODE = [26, 15, 1];
const MIN_MEMORY_MB = 2048;
/** The run's temporary directory: `<tmpdir>/pi-verify-XXXXXX`, short enough for Chromium's socket path (see `check`). */
const TMP_PREFIX = "pi-verify-";
/** Chromium's process singleton socket, `<tmp>/org.chromium.Chromium.XXXXXX/SingletonSocket`, must fit a 108-character path. */
const TMP_ROOM = 107 - "pi-verify-XXXXXX/org.chromium.Chromium.XXXXXX/SingletonSocket".length;
/** What every process of a run carries in its environment, so the run's own leftovers can be found again. */
const MARK = "PI_ROAM_VERIFY_RUN";
const CHROMIUM_PATHS = [
	"/usr/bin/chromium",
	"/usr/bin/chromium-browser",
	"/usr/bin/google-chrome",
	"/Applications/Chromium.app/Contents/MacOS/Chromium",
	"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
];

const options = parseArgs(process.argv.slice(2));
if (options.doctor) process.exit(doctor());
if (options.list) {
	list();
	process.exit(0);
}
if (options.clean) {
	await clean();
	process.exit(0);
}
process.exit(await verify());

// ---------------------------------------------------------------------------------------------------------------------

/** Runs the selected cases and answers the exit code. */
async function verify() {
	const problems = check();
	if (problems.length > 0) return refuse(problems);

	const runId = `${new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "")}-${process.pid}`;
	const runDir = join(VERIFY, runId);
	// The run's own temporary directory, short: Chromium's socket path under it must stay under 108 characters.
	const tmp = mkdtempSync(join(tmpdir(), TMP_PREFIX));
	mkdirSync(join(runDir, "cases"), { recursive: true });
	mkdirSync(join(runDir, "failures"), { recursive: true });
	const log = join(runDir, "run.log");
	const found = chromium();
	const record = {
		run: runId,
		command: process.argv.slice(2),
		startedAt: new Date().toISOString(),
		pid: process.pid,
		tmp,
		node: process.version,
		piRoam: piRoamVersion() ?? "missing",
		chromium: found?.version ?? "missing",
		cases: [],
	};
	writeFileSync(join(runDir, "run.json"), `${JSON.stringify(record, null, 2)}\n`);
	const say = (text) => {
		process.stdout.write(text);
		appendFileSync(log, text);
	};
	say(`browser tier: run ${runId}\n  node ${record.node}, pi-roam ${record.piRoam}, ${record.chromium}\n`);
	say(`  evidence: ${runDir}\n\n`);

	// A signal stops the cases, and the end of the run (however it ended) takes away what the run started.
	const stopped = new AbortController();
	const onSignal = (signal) => () => stopped.abort(new Error(`the run was stopped by ${signal}`));
	for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, onSignal(signal));

	const cases = [];
	const stream = run({
		files: selectedFiles(),
		cwd: ROOT,
		timeout: CASE_TIMEOUT_MS,
		testNamePatterns: [pattern()],
		execArgv: ["--disable-warning=ExperimentalWarning", "--import", "@earendil-works/pi-roam/v1/testing/register"],
		env: {
			...process.env,
			PI_ROAM_BROWSER_TESTS: "1",
			CHROMIUM_BIN: found?.path,
			PI_ROAM_VERIFY_DIR: runDir,
			PI_ROAM_SHOTS: join(runDir, "failures"),
			TMPDIR: tmp,
			[MARK]: runId,
			NODE_OPTIONS: [process.env.NODE_OPTIONS, `--max-old-space-size=${HEAP_MB}`].filter(Boolean).join(" "),
		},
		signal: stopped.signal,
	});
	try {
		for await (const line of report(stream, cases)) say(line);
	} catch (error) {
		if (!stopped.signal.aborted) throw error;
		say(`\n${error.message}\n`);
	} finally {
		const left = await endRun(runId, tmp);
		record.finishedAt = new Date().toISOString();
		record.cases = cases;
		writeFileSync(join(runDir, "run.json"), `${JSON.stringify(record, null, 2)}\n`);
		if (left.length > 0) say(`\nended ${left.length} process(es) the run left: ${left.join(", ")}\n`);
	}

	const failed = cases.filter((each) => !each.ok);
	say(`\n${cases.length} case(s): ${cases.length - failed.length} passed, ${failed.length} failed\n`);
	say(`  evidence: ${runDir}\n`);
	if (stopped.signal.aborted) return 130;
	if (cases.length === 0) {
		say("  no case ran: the selection matches none\n");
		return 1;
	}
	return failed.length === 0 ? 0 : 1;
}

/** The test events as the lines of a run's log: a line a case, its failure in full, and what the cases wrote. */
async function* report(source, cases) {
	// The stream yields each event as `{ type, data }`.
	for await (const { type, data } of source) {
		const details = data.details ?? {};
		const ms = seconds(details.duration_ms);
		if (type === "test:pass" && isCase(data.name)) {
			cases.push({ case: data.name, ok: true, ms: Math.round(details.duration_ms) });
			yield `✔ ${data.name} (${ms})\n`;
		} else if (type === "test:fail" && isCase(data.name)) {
			cases.push({ case: data.name, ok: false, ms: Math.round(details.duration_ms) });
			yield `✖ ${data.name} (${ms})\n${indent(failure(details.error))}\n`;
		} else if (type === "test:fail") {
			// A test file that did not run: its cases never started.
			cases.push({ case: `${data.name} (the file)`, ok: false, ms: Math.round(details.duration_ms) });
			yield `✖ ${data.name}: the file did not run (${ms})\n${indent(failure(details.error))}\n`;
		} else if (type === "test:stderr" || type === "test:stdout") {
			const text = String(data.message ?? "");
			if (text.trim() !== "") yield `${indent(`[${base(data.file ?? data.name)}] ${text}`)}\n`;
		} else if (type === "test:diagnostic" && /^(tests|pass|fail|cancelled) \d/.test(String(data.message))) {
			yield `  ${data.message}\n`;
		}
	}
}

/** A case's name as `journey` and `comparison` make it: `<id> [<look>]`. */
function isCase(name) {
	return typeof name === "string" && /^[a-z0-9-]+ \[(desktop|phone)\]$/.test(name);
}

/** What a failed test's error says, as lines. */
function failure(error) {
	if (error === undefined || error === null) return "failed";
	const lines = [error.stack ?? error.message ?? error.cause ?? "failed"];
	if (error.expected !== undefined || error.actual !== undefined) {
		lines.push(`expected: ${JSON.stringify(error.expected)}`, `actual:   ${JSON.stringify(error.actual)}`);
	}
	return lines.join("\n");
}

function base(path) {
	return String(path).split("/").pop();
}

/** Ends what `runId` started and removes its temporary files: its processes, then its `tmp`. Answers the ended pids. */
async function endRun(runId, tmp) {
	const left = leftOf(runId, tmp);
	if (left.length > 0) {
		for (const pid of left) kill(pid, "SIGTERM");
		const until = Date.now() + 5000;
		while (Date.now() < until && leftOf(runId, tmp).length > 0)
			await new Promise((resolve) => setTimeout(resolve, 100));
		for (const pid of leftOf(runId, tmp)) kill(pid, "SIGKILL");
	}
	rmSync(tmp, { recursive: true, force: true });
	return left;
}

/**
 * The pids of the processes `runId` started, this process aside: those that carry its mark in their environment (the
 * test processes and the workers they fork), and the Chromium processes on the run's own profile directory. Chromium
 * starts with an empty environment, so the mark finds no Chromium: its profile under the run's `tmp` does.
 */
function leftOf(runId, tmp) {
	return [...new Set([...marked(runId), ...onProfile(tmp)])];
}

/** The pids of the processes that carry `PI_ROAM_VERIFY_RUN=<runId>` in their environment. */
function marked(runId) {
	if (!existsSync("/proc")) return [];
	const found = [];
	for (const entry of readdirSync("/proc")) {
		if (!/^\d+$/.test(entry) || Number(entry) === process.pid) continue;
		try {
			if (readFileSync(`/proc/${entry}/environ`, "utf8").split("\0").includes(`${MARK}=${runId}`))
				found.push(Number(entry));
		} catch {
			// Not readable (another user's, or gone): not ours to end.
		}
	}
	return found;
}

function kill(pid, signal) {
	try {
		process.kill(pid, signal);
	} catch {
		// Already gone.
	}
}

/** The pids of the processes that run on a profile under `tmp` (the browser and its helpers name it on their command line). */
function onProfile(tmp) {
	if (!existsSync("/proc")) return [];
	const needle = `--user-data-dir=${tmp}/`;
	const found = [];
	for (const entry of readdirSync("/proc")) {
		if (!/^\d+$/.test(entry) || Number(entry) === process.pid) continue;
		try {
			if (readFileSync(`/proc/${entry}/cmdline`, "utf8").includes(needle)) found.push(Number(entry));
		} catch {
			// Not readable (another user's, or gone): not ours to end.
		}
	}
	return found;
}

/** The name pattern for the selected cases: the ids `--case` starts with (each an id in full) and the look. */
function pattern() {
	// No literal space in the pattern: one in it selected no case in the child (Node 26.15.1, seen 2026-12-25).
	const look = options.looks.length === 1 ? `\\s\\[${options.looks[0]}\\]$` : "";
	const ids = options.cases.flatMap((prefix) => declaredCases().filter((id) => id.startsWith(prefix)));
	const whole = [...new Set(ids)].map((id) => id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
	if (whole.length === 0) return new RegExp(look === "" ? "." : look);
	return new RegExp(`^(?:${whole.join("|")})${look === "" ? "(?:\\s|$)" : look}`);
}

/** Cleans what an interrupted run left: its processes and its temporary files, never its evidence. */
async function clean() {
	const stale = staleRuns();
	const chosen = options.all
		? stale
		: stale.filter((each) => options.run === undefined || each.run === options.run).slice(-1);
	if (chosen.length === 0) {
		console.log(
			options.run === undefined ? "no interrupted run to clean" : `run ${options.run} has nothing to clean`,
		);
		return;
	}
	for (const { run: runId, tmp } of chosen) {
		const ended = await endRun(runId, tmp);
		console.log(
			`cleaned ${runId}: ended ${ended.length} process(es)${ended.length > 0 ? ` (${ended.join(", ")})` : ""}, removed ${tmp}`,
		);
		console.log(`  evidence kept: ${join(VERIFY, runId)}`);
	}
}

/** The runs that were interrupted: their runner is gone, and their temporary files or processes are still there. */
function staleRuns() {
	if (!existsSync(VERIFY)) return [];
	const stale = [];
	for (const runId of readdirSync(VERIFY).sort()) {
		const runDir = join(VERIFY, runId);
		const record = readJson(join(runDir, "run.json"));
		if (record === undefined || typeof record.tmp !== "string") continue;
		if (record.finishedAt === undefined && alive(record.pid)) continue;
		if (existsSync(record.tmp) || leftOf(runId, record.tmp).length > 0)
			stale.push({ run: runId, pid: record.pid, tmp: record.tmp });
	}
	return stale;
}

function alive(pid) {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

/** What this machine needs for the tier, as problems (none: it can run). Reads only. */
function check() {
	const problems = [];
	const node = process.versions.node.split(".").map(Number);
	const older = (at) => node[at] < MIN_NODE[at] || (node[at] === MIN_NODE[at] && at < 2 && older(at + 1));
	if (older(0)) problems.push(`node ${process.version}: the tier needs ${MIN_NODE.join(".")} or newer`);
	const piRoam = piRoamVersion();
	if (piRoam === undefined)
		problems.push("node_modules/@earendil-works/pi-roam is missing: run `npm install --ignore-scripts`");
	const found = chromium();
	if (found === undefined) problems.push(`no Chromium: set CHROMIUM_BIN, or put one at ${CHROMIUM_PATHS[0]}`);
	const memory = availableMemoryMb();
	if (memory !== undefined && memory < MIN_MEMORY_MB)
		problems.push(`${memory} MB of memory available: the tier needs about ${MIN_MEMORY_MB} MB`);
	if (tmpdir().length > TMP_ROOM) {
		problems.push(
			`the temporary directory ${tmpdir()} is too long for Chromium's socket (${tmpdir().length} characters, at most ${TMP_ROOM}): set TMPDIR to a shorter directory`,
		);
	}
	if (testFiles().length === 0) problems.push(`no test file in ${TEST_DIR}`);
	for (const { run: runId } of staleRuns()) {
		problems.push(`run ${runId} was interrupted and is still there: \`npm run test:browser -- --clean\``);
	}
	return problems;
}

/** Prints the checks, and answers the exit code: 0 when the tier can run. */
function doctor() {
	const problems = check();
	const piRoam = piRoamVersion();
	const found = chromium();
	const memory = availableMemoryMb();
	console.log(`node      ${process.version}`);
	console.log(`pi-roam   ${piRoam ?? "missing"} (node_modules/@earendil-works/pi-roam)`);
	console.log(`chromium  ${found === undefined ? "missing" : `${found.version} (${found.path})`}`);
	console.log(`memory    ${memory === undefined ? "unknown" : `${memory} MB available`}`);
	console.log(`tmp       ${tmpdir()} (${tmpdir().length} of ${TMP_ROOM} characters)`);
	const runs = existsSync(VERIFY) ? readdirSync(VERIFY).length : 0;
	console.log(`runs      ${runs} under ${VERIFY}`);
	if (problems.length === 0) {
		console.log("ready: the browser tier can run");
		return 0;
	}
	for (const problem of problems) console.log(`problem: ${problem}`);
	return 1;
}

function refuse(problems) {
	for (const problem of problems) console.error(`problem: ${problem}`);
	console.error("nothing ran: `npm run test:browser -- --doctor` says what this machine needs");
	return 1;
}

/** Prints the case ids the test files declare. */
function list() {
	const ids = declaredCases();
	if (ids.length === 0) console.log("no case is declared");
	for (const id of ids) console.log(id);
}

/** The test files of the tier, by name. */
function testFiles() {
	return readdirSync(TEST_DIR)
		.filter((name) => name.endsWith(".test.ts"))
		.sort();
}

/** The test files to run: those `--file` names, or all. */
function selectedFiles() {
	const all = testFiles();
	const chosen = options.files.length === 0 ? all : options.files.map((name) => `${name}.test.ts`);
	for (const name of chosen) {
		if (!all.includes(name)) fail(`no test file \`test/browser/${name}\`; the files are: ${all.join(", ")}`);
	}
	return chosen.map((name) => join("test", "browser", name));
}

/** The ids `journey` and `comparison` are called with in the test files, in file order. */
function declaredCases() {
	const ids = [];
	for (const name of testFiles()) {
		const source = readFileSync(join(TEST_DIR, name), "utf8");
		for (const [, id] of source.matchAll(/^\s*(?:journey|comparison)\(\s*"([a-z0-9-]+)"/gm)) {
			if (!ids.includes(id)) ids.push(id);
		}
	}
	return ids;
}

function piRoamVersion() {
	return readJson(join(ROOT, "node_modules", "@earendil-works", "pi-roam", "package.json"))?.version;
}

/** The Chromium to drive: `CHROMIUM_BIN`, else the first of the usual places. */
function chromium() {
	for (const path of [process.env.CHROMIUM_BIN, ...CHROMIUM_PATHS]) {
		if (path === undefined || path === "" || !existsSync(path)) continue;
		const version = spawnSync(path, ["--version"], { encoding: "utf8" }).stdout?.trim();
		if (version !== undefined && version !== "") return { path, version };
	}
	return undefined;
}

function availableMemoryMb() {
	try {
		const available = /^MemAvailable:\s+(\d+) kB$/m.exec(readFileSync("/proc/meminfo", "utf8"))?.[1];
		return available === undefined ? undefined : Math.round(Number(available) / 1024);
	} catch {
		return undefined;
	}
}

function readJson(path) {
	try {
		return JSON.parse(readFileSync(path, "utf8"));
	} catch {
		return undefined;
	}
}

function seconds(ms) {
	return `${((ms ?? 0) / 1000).toFixed(1)}s`;
}

function indent(text) {
	return text
		.trimEnd()
		.split("\n")
		.map((line) => `    ${line}`)
		.join("\n");
}

function parseArgs(argv) {
	const parsed = {
		doctor: false,
		clean: false,
		list: false,
		all: false,
		run: undefined,
		cases: [],
		looks: [],
		files: [],
	};
	for (let index = 0; index < argv.length; index++) {
		const arg = argv[index];
		const value = () => {
			const next = argv[++index];
			if (next === undefined) fail(`\`${arg}\` needs a value`);
			return next;
		};
		switch (arg) {
			case "--doctor":
				parsed.doctor = true;
				break;
			case "--clean":
				parsed.clean = true;
				break;
			case "--list":
				parsed.list = true;
				break;
			case "--all":
				parsed.all = true;
				break;
			case "--run":
				parsed.run = value();
				break;
			case "--case":
				parsed.cases.push(value());
				break;
			case "--look":
				parsed.looks.push(value());
				break;
			case "--file":
				parsed.files.push(value());
				break;
			default:
				fail(`unknown argument \`${arg}\``);
		}
	}
	if (parsed.looks.some((look) => look !== "desktop" && look !== "phone")) fail("`--look` is desktop or phone");
	if (parsed.looks.length > 1) fail("one `--look` at a time");
	const cases = declaredCases();
	for (const id of parsed.cases) {
		if (!cases.some((each) => each.startsWith(id)))
			fail(`no case starts with \`${id}\`; the cases are: ${cases.join(", ")}`);
	}
	return parsed;
}

function fail(message) {
	console.error(`test:browser: ${message}`);
	process.exit(2);
}
