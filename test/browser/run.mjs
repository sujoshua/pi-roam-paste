#!/usr/bin/env node
// Runs the browser tests. Usage:
//   npm run test:browser -- [--doctor | --clean | --list] [--case <id>]... [--look <look>] [--file <name>]...
//                            [--run <id>] [--all]
//
// Each run packs the plugin once, extracts that archive into the run's temporary directory, and starts a Pi Roam server
// and headless Chromium for each case through `node:test` (`test/browser/*.test.ts`). Every run gets its own evidence
// and temporary directory; the runner cleans up the processes and temporary files it starts.
//
//   (default)   runs the selected cases and writes evidence under
//               <tmpdir>/pi-roam-paste-evidence/verify/<run>/
//   --doctor    checks whether this machine can run the tier and lists interrupted runs (read-only)
//   --list      prints the case ids declared in the test files (read-only)
//   --clean     stops leftover processes and removes temporary files from an interrupted run, keeping its evidence
//
// `--case <id>` selects cases whose id starts with the given prefix (repeatable). `--look desktop|phone` selects
// one look, `--file <name>` selects one test file, and `--run <id>` or `--all` choose which runs `--clean` targets.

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
/** Where runs keep their evidence, outside the repository because a Pi watching the plugin folder marks it changed on any write. */
const VERIFY = join(tmpdir(), "pi-roam-paste-evidence", "verify");
const TEST_DIR = join(ROOT, "test", "browser");
const CASE_TIMEOUT_MS = 120_000;
/** Heap limit for each test process, so a runaway case cannot take down the machine. */
const HEAP_MB = 4096;
const MIN_NODE = [26, 15, 1];
const MIN_MEMORY_MB = 2048;
/** The run's temporary directory, `<tmpdir>/pi-verify-XXXXXX`, kept short for Chromium's socket path (see `check`). */
const TMP_PREFIX = "pi-verify-";
/** Chromium's singleton socket `<tmp>/org.chromium.Chromium.XXXXXX/SingletonSocket` must fit in a 108-character path. */
const TMP_ROOM = 107 - "pi-verify-XXXXXX/org.chromium.Chromium.XXXXXX/SingletonSocket".length;
/** Environment variable carried by every process of a run, so leftover processes can be found again. */
const MARK = "PI_ROAM_VERIFY_RUN";
const EXPECTED_PACKAGE_FILES = [
	"CHANGELOG.md",
	"LICENSE",
	"README.md",
	"package.json",
	"paste.ts",
	"plugin.json",
	"plugin.ts",
	"web.tsx",
];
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

/** Runs the selected cases and returns the exit code. */
async function verify() {
	const problems = check();
	if (problems.length > 0) return refuse(problems);

	const runId = `${new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "")}-${process.pid}`;
	const runDir = join(VERIFY, runId);
	// Keep this temporary directory short so Chromium's socket path stays under 108 characters.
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

	// Signals stop the cases. The end of the run cleans up everything it started, however it ended.
	const stopped = new AbortController();
	const onSignal = (signal) => () => stopped.abort(new Error(`the run was stopped by ${signal}`));
	for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, onSignal(signal));

	const cases = [];
	let errorMessage;
	try {
		const packed = packPlugin(runDir);
		record.package = {
			archive: packed.archive,
			name: packed.name,
			version: packed.version,
			files: packed.files,
			integrity: packed.integrity,
		};
		const pluginDir = extractPlugin(packed.archive, tmp);
		writeFileSync(join(runDir, "run.json"), `${JSON.stringify(record, null, 2)}\n`);
		say(`  package: ${packed.name}@${packed.version} (${packed.files.length} files)\n\n`);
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
				PI_ROAM_PLUGIN_PACKAGE: pluginDir,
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
		}
	} catch (error) {
		if (!stopped.signal.aborted) {
			errorMessage = error instanceof Error ? (error.stack ?? error.message) : String(error);
			say(`\n${errorMessage}\n`);
		}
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
	if (errorMessage !== undefined) return 1;
	if (cases.length === 0) {
		say("  no case ran: the selection matches none\n");
		return 1;
	}
	return failed.length === 0 ? 0 : 1;
}

/** Turns test events into log lines for each case, including full failures and test output. */
async function* report(source, cases) {
	// Each event from the stream has the shape `{ type, data }`.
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
			// The test file did not run, so none of its cases started.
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

/** A case name in the form `<id> [<look>]`, as `journey` and `comparison` create it. */
function isCase(name) {
	return typeof name === "string" && /^[a-z0-9-]+ \[(desktop|phone)\]$/.test(name);
}

/** Formats a failed test's error as lines of text. */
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

/** Builds and checks the plugin archive that this run's browser cases load. */
function packPlugin(runDir) {
	const dir = join(runDir, "package");
	mkdirSync(dir, { recursive: true });
	const result = spawnSync("npm", ["pack", "--ignore-scripts", "--json", "--pack-destination", dir], {
		cwd: ROOT,
		encoding: "utf8",
	});
	if (result.error !== undefined) throw result.error;
	if (result.status !== 0) throw new Error(`npm pack failed: ${result.stderr.trim() || result.stdout.trim()}`);
	let parsed;
	try {
		parsed = JSON.parse(result.stdout);
	} catch {
		throw new Error(`npm pack returned no JSON: ${result.stdout.trim()}`);
	}
	const entries = Array.isArray(parsed) ? parsed : Object.values(parsed);
	if (entries.length !== 1) throw new Error(`npm pack produced ${entries.length} archives, expected one`);
	const [packed] = entries;
	if (typeof packed?.filename !== "string") throw new Error("npm pack produced no filename");
	const files = packed.files.map((file) => file.path).sort();
	if (JSON.stringify(files) !== JSON.stringify(EXPECTED_PACKAGE_FILES)) {
		throw new Error(`the package holds ${files.join(", ")}; expected ${EXPECTED_PACKAGE_FILES.join(", ")}`);
	}
	const packageJson = readJson(join(ROOT, "package.json"));
	const pluginJson = readJson(join(ROOT, "plugin.json"));
	if (packageJson === undefined || pluginJson === undefined) {
		throw new Error("package.json or plugin.json could not be read");
	}
	if (packageJson.version !== pluginJson.version || packed.version !== packageJson.version) {
		throw new Error(
			`versions differ: package.json ${packageJson.version}, plugin.json ${pluginJson.version}, archive ${packed.version}`,
		);
	}
	if (packed.name !== packageJson.name) {
		throw new Error(`the archive is ${packed.name}; package.json names ${packageJson.name}`);
	}
	return {
		archive: join(dir, packed.filename),
		name: packed.name,
		version: packed.version,
		files,
		integrity: packed.integrity,
	};
}

/** Extracts `archive` into `tmp` and returns the package folder the server loads. */
function extractPlugin(archive, tmp) {
	const dir = join(tmp, "extracted");
	mkdirSync(dir, { recursive: true });
	const result = spawnSync("tar", ["-xzf", archive, "-C", dir], { encoding: "utf8" });
	if (result.error !== undefined) throw result.error;
	if (result.status !== 0) throw new Error(`the archive could not be extracted: ${result.stderr.trim()}`);
	const folder = join(dir, "package");
	if (!existsSync(folder)) throw new Error(`the archive has no package folder: ${archive}`);
	return folder;
}

/** Stops processes started by `runId`, removes its temporary directory, and returns the stopped pids. */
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
 * Returns pids of processes started by `runId`, excluding this process. It finds test processes and their forked
 * workers by the environment mark, and Chromium processes by the run's profile directory, since Chromium starts
 * with an empty environment.
 */
function leftOf(runId, tmp) {
	return [...new Set([...marked(runId), ...onProfile(tmp)])];
}

/** Returns pids of processes carrying `PI_ROAM_VERIFY_RUN=<runId>` in their environment. */
function marked(runId) {
	if (!existsSync("/proc")) return [];
	const found = [];
	for (const entry of readdirSync("/proc")) {
		if (!/^\d+$/.test(entry) || Number(entry) === process.pid) continue;
		try {
			if (readFileSync(`/proc/${entry}/environ`, "utf8").split("\0").includes(`${MARK}=${runId}`))
				found.push(Number(entry));
		} catch {
			// Not readable, perhaps another user's process or already gone, so leave it alone.
		}
	}
	return found;
}

function kill(pid, signal) {
	try {
		process.kill(pid, signal);
	} catch {
		// The process is already gone.
	}
}

/** Returns pids of processes using a profile under `tmp`, found by their command line. */
function onProfile(tmp) {
	if (!existsSync("/proc")) return [];
	const needle = `--user-data-dir=${tmp}/`;
	const found = [];
	for (const entry of readdirSync("/proc")) {
		if (!/^\d+$/.test(entry) || Number(entry) === process.pid) continue;
		try {
			if (readFileSync(`/proc/${entry}/cmdline`, "utf8").includes(needle)) found.push(Number(entry));
		} catch {
			// Not readable, perhaps another user's process or already gone, so leave it alone.
		}
	}
	return found;
}

/** Builds the test name pattern for the selected cases from `--case` prefixes and the look. */
function pattern() {
	// Avoid a literal space in the pattern. A literal space matched no case in the child process on Node 26.15.1.
	const look = options.looks.length === 1 ? `\\s\\[${options.looks[0]}\\]$` : "";
	const ids = options.cases.flatMap((prefix) => declaredCases().filter((id) => id.startsWith(prefix)));
	const whole = [...new Set(ids)].map((id) => id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
	if (whole.length === 0) return new RegExp(look === "" ? "." : look);
	return new RegExp(`^(?:${whole.join("|")})${look === "" ? "(?:\\s|$)" : look}`);
}

/** Cleans up processes and temporary files left by interrupted runs. Evidence is kept. */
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

/** Finds interrupted runs whose runner is gone but whose temporary files or processes remain. */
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

/** Checks this machine's requirements for the tier and returns a list of problems. Read-only. */
function check() {
	const problems = [];
	const node = process.versions.node.split(".").map(Number);
	const older = (at) => node[at] < MIN_NODE[at] || (node[at] === MIN_NODE[at] && at < 2 && older(at + 1));
	if (older(0)) problems.push(`node ${process.version}: the tier needs ${MIN_NODE.join(".")} or newer`);
	const piRoam = piRoamVersion();
	if (piRoam === undefined)
		problems.push("node_modules/@earendil-works/pi-roam is missing: run `npm install --ignore-scripts`");
	if (npmVersion() === undefined) problems.push("npm is missing: run the tier with Node.js 26.15.1 or newer");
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

/** Prints the check results and returns exit code 0 when the tier can run. */
function doctor() {
	const problems = check();
	const piRoam = piRoamVersion();
	const found = chromium();
	const memory = availableMemoryMb();
	console.log(`node      ${process.version}`);
	console.log(`pi-roam   ${piRoam ?? "missing"} (node_modules/@earendil-works/pi-roam)`);
	console.log(`npm       ${npmVersion() ?? "missing"}`);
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

/** Prints the case ids declared in the test files. */
function list() {
	const ids = declaredCases();
	if (ids.length === 0) console.log("no case is declared");
	for (const id of ids) console.log(id);
}

/** Returns the test files of the tier, sorted by name. */
function testFiles() {
	return readdirSync(TEST_DIR)
		.filter((name) => name.endsWith(".test.ts"))
		.sort();
}

/** Returns the test files selected by `--file`, or all of them. */
function selectedFiles() {
	const all = testFiles();
	const chosen = options.files.length === 0 ? all : options.files.map((name) => `${name}.test.ts`);
	for (const name of chosen) {
		if (!all.includes(name)) fail(`no test file \`test/browser/${name}\`; the files are: ${all.join(", ")}`);
	}
	return chosen.map((name) => join("test", "browser", name));
}

/** Collects case ids passed to `journey` and `comparison` in the test files, in file order. */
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

function npmVersion() {
	const result = spawnSync("npm", ["--version"], { encoding: "utf8" });
	const version = result.stdout?.trim();
	return result.status === 0 && version !== "" ? version : undefined;
}

/** Returns the Chromium binary from `CHROMIUM_BIN` or the first usual location that exists. */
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
