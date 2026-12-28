// Browser test harness for `npm run test:browser`. It starts Pi Roam's real server with this plugin staged in,
// opens a session page signed in as the owner, and performs composer actions as a person would, including
// clipboard paste, mouse clicks or finger presses, and key presses. Every observation is a plain value from the
// page or the server, never a DOM element. Steps wait for their result instead of sleeping, with the case timeout
// as the only deadline. Finger presses rest on a chip for `FINGER_MS`, and mouse drags move in steps.
//
// The repository cannot be the server's tested root because it contains
// `node_modules/@earendil-works/pi-roam/plugins`, which runs built-in plugins, and plugins cannot nest.
// The harness copies the plugin's sources into the server's user root and applies them there instead.
// Evidence goes under the system temporary directory because a Pi watching the plugin folder marks it changed on writes.

import assert from "node:assert/strict";
import { cp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { INPUT_ENTRY, saidParts } from "@earendil-works/pi-roam/v1/harness";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	type Browser,
	DESKTOP,
	ids,
	owner as machineOwner,
	type OpenedPage,
	openPage,
	PHONE,
	TEST_MODEL_PROVIDER,
	type TestServer,
	targetPath,
	testModelProvider,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView, EntryRecord } from "@earendil-works/pi-roam/v1/web";

/** The two looks a journey runs in, desktop with a mouse and phone with a finger. */
export type Look = "desktop" | "phone";

/** A chip in the field, as the page shows it. */
export type Chip = { readonly id: string; readonly kind: string; readonly label: string };

/** One segment of the stored draft, either words or a chip. */
export type Segment =
	| string
	| { readonly kind: string; readonly id?: string; readonly label?: string; readonly text?: string };

/** The caret in the field. `collapsed` means it is a caret rather than a range, and `after` counts characters after it. */
export type Caret = { readonly collapsed: boolean; readonly inField: boolean; readonly after: number };

/** The composer's controls row. Each button's box is [left, top, width, height], and `buttons` holds the labels. */
export type Layout = {
	readonly attach: readonly number[] | null;
	readonly send: readonly number[] | null;
	readonly buttons: readonly (string | null)[];
};

/** One recorded step of a journey. */
type Step = { readonly step: string; readonly observed?: Record<string, unknown>; readonly shot?: string };

/** Options for a journey, including its id, look, plugin setting and agent answers. */
export type JourneyOptions = {
	readonly id: string;
	readonly look: Look;
	/** Whether the plugin is staged in. Defaults to true; comparison cases turn it off. */
	readonly plugin?: boolean;
	/** The agent's answers in turn. The last answer repeats, and the default is one short sentence. */
	readonly answers?: readonly string[];
};

const PLUGIN_ROOT = fileURLToPath(new URL("../../", import.meta.url));
const PLUGIN_NAME = "joshua.paste-editor";
/** Top-level folders to skip when staging the plugin, namely dependencies and tests. */
const NOT_SOURCES = new Set(["node_modules", "test"]);
/** Where this run's evidence goes, either the runner's directory or one this process creates. */
const VERIFY_DIR =
	process.env.PI_ROAM_VERIFY_DIR ??
	join(
		tmpdir(),
		"pi-roam-paste-evidence",
		"verify",
		`${new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "")}-${process.pid}`,
	);

// Selectors for the elements rendered by the built-in composer and transcript.
const FIELD = "[data-message]";
const SEND = "[data-composer-send]";
const ATTACH = "[data-composer-attach]";
const HOSTS = "[data-message] [data-chip-id]";
const TRANSCRIPT = "[data-transcript]";
const USER_ROW = "[data-transcript-user]";
const ANSWER = '[data-transcript-answer="final"] [data-transcript-markdown]';
const QUOTE = '[data-transcript-answer="final"] [data-transcript-quote]';
const ANNOUNCER = '[data-elanor-announcer="polite"]';
const PLUGIN_MARK = "[data-paste-unfold]";
/** How long a finger rests on a chip. This is a slow tap, shorter than the system's long press. */
const FINGER_MS = 300;

/** Returns `count` lines of text, each `<prefix> <n>`. */
export function lines(count: number, prefix = "line"): string {
	return Array.from({ length: count }, (_, index) => `${prefix} ${index + 1}`).join("\n");
}

/** A draft's structure without ids and texts that differ between runs, used to compare two runs. */
export function shape(draft: readonly Segment[]): readonly unknown[] {
	return draft.map((segment) =>
		typeof segment === "string"
			? { words: segment.length }
			: { kind: segment.kind, label: segment.label, text: segment.text?.length },
	);
}

/** Options a journey or comparison starts with, besides id and look. */
export type Start = Omit<JourneyOptions, "id" | "look">;

/**
 * Registers `run` as the test case `<id> [<look>]` for each look. Each case gets its own server, page and session.
 * It fails when `run` throws, when the page or server logs an error, or when the case times out.
 */
export function journey(
	id: string,
	run: (session: Session) => Promise<void>,
	looks: readonly Look[] = ["desktop", "phone"],
	start: Start = {},
): void {
	for (const look of looks) {
		caseOf(`${id} [${look}]`, async (signal) => {
			const session = await Session.open({ id, look, ...start, signal });
			try {
				await run(session);
				await session.expectClean();
			} finally {
				await session.close();
			}
		});
	}
}

/**
 * Registers `observe` as the test case `<id> [<look>]` for each look and runs it twice, once without the plugin and
 * once with it. `observe` returns plain values without ids that differ between runs, and the case fails unless both
 * runs return the same. Each run records its own evidence, so `observe` notes its steps on the session.
 */
export function comparison(
	id: string,
	observe: (session: Session) => Promise<Record<string, unknown>>,
	looks: readonly Look[] = ["desktop", "phone"],
	start: Start = {},
): void {
	for (const look of looks) {
		caseOf(`${id} [${look}]`, async (signal) => {
			const seen: Record<string, unknown>[] = [];
			for (const plugin of [false, true]) {
				const session = await Session.open({ id, look, ...start, plugin, signal });
				try {
					seen.push(await observe(session));
					await session.expectClean();
				} finally {
					await session.close();
				}
			}
			assert.deepEqual(seen[1], seen[0], "the page shows the same with the plugin as without it");
		});
	}
}

/** Returns the chip at `at` in the draft, failing if there are words or nothing there. */
export function chipAt(draft: readonly Segment[], at: number): Exclude<Segment, string> {
	const segment = draft[at];
	assert.ok(segment !== undefined && typeof segment !== "string", `the draft holds a chip at ${at}`);
	return segment;
}

/** Registers one test case. `body` receives the abort signal for the case and fails with whatever it throws. */
function caseOf(name: string, body: (signal: AbortSignal) => Promise<void>): void {
	it(name, async (t) => {
		await body(t.signal);
	});
}

/** A session page with its composer, plus the steps a person takes there. */
export class Session {
	readonly id: string;
	readonly look: Look;
	/** Whether the plugin is staged in. */
	readonly plugin: boolean;
	readonly page: OpenedPage;
	readonly browser: Browser;
	/** Where the server serves the page. */
	readonly origin: string;
	/** The session the composer sends to. */
	readonly session: SessionId;
	readonly #steps: Step[] = [];
	#shots = 0;
	readonly #signal: AbortSignal | undefined;

	private constructor(options: JourneyOptions, page: OpenedPage, session: SessionId, signal: AbortSignal | undefined) {
		this.id = options.id;
		this.look = options.look;
		this.plugin = options.plugin ?? true;
		this.page = page;
		this.browser = page.browser;
		this.origin = page.origin;
		this.session = session;
		this.#signal = signal;
	}

	/**
	 * Opens a session page with its own Pi Roam server and data directory. Unless `plugin` is false, the plugin is
	 * staged and applied. The session's agent answers with `answers`, and the page is signed in as the machine's owner.
	 */
	static async open(options: JourneyOptions & { readonly signal?: AbortSignal }): Promise<Session> {
		const { id, look, plugin = true, answers = ["ok"] } = options;
		const page = await openPage(
			{
				plugins: [TEST_MODEL_PROVIDER],
				as: (server, ctx) => machineOwner(server, ctx),
				viewport: look === "phone" ? PHONE : DESKTOP,
			},
			context,
		);
		try {
			if (plugin) await stagePlugin(page.server);
			const pi = await page.server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
			const provider = await testModelProvider(
				page.server,
				{ workspace: pi, by: page.as, script: [...answers] },
				context,
			);
			const made = await page.server.host.root(async (ctx) => {
				const things = await ctx.get(Things, {});
				const by = { kind: "person", person: page.as.person } as const;
				const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
				const session = await makeWorkspace(
					things,
					SessionWorkspace,
					{ workspace: pi, name: `Verify ${id} ${look}`, input: { model }, by },
					ctx,
				);
				return { pi, session: sessionOf(session.workspace) };
			}, context);
			await page.open(
				targetPath(
					[made.pi, made.session],
					{ kind: "workspace", workspace: made.session },
					{ kind: "app", app: ids.view("pi.coding.app") },
				),
			);
			// Wait until the field and its controls exist. With the plugin loaded, composer parts render one pass later.
			await page.browser.wait(
				`document.querySelector('${FIELD}[contenteditable="true"]') !== null && document.querySelector('${ATTACH}') !== null`,
			);
			const session = new Session(options, page, made.session, options.signal);
			await session.#watchAnnouncements();
			await session.#watchSelectionStarts();
			const staged = await session.pluginInPage();
			if (staged !== session.plugin)
				throw new Error(`the plugin is ${staged ? "in" : "not in"} the page, against the journey's setting`);
			await session.note("open", { pluginInPage: staged });
			return session;
		} catch (error) {
			await page.close(context).catch(() => {});
			throw error;
		}
	}

	// ---- Steps a person takes

	/**
	 * Writes `text` to the clipboard and pastes it at the end of the field using the keyboard paste (Ctrl+V, or a
	 * phone with a keyboard). Returns the new chip's id, or `null` when the text stayed words.
	 */
	async paste(text: string): Promise<string | null> {
		await this.browser.call("Browser.grantPermissions", {
			permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"],
			origin: this.origin,
			browserContextId: this.browser.context,
		});
		await this.browser.evaluate(`navigator.clipboard.writeText(${JSON.stringify(text)})`);
		await this.caretToEnd();
		const before = await this.draft();
		await this.#key("v", "KeyV", 86, { ctrl: true, commands: ["paste"] });
		const after = await this.waitFor(
			"the paste to reach the draft",
			() => this.draft(),
			(draft) => JSON.stringify(draft) !== JSON.stringify(before),
		);
		const added = after.filter(
			(segment): segment is Exclude<Segment, string> =>
				typeof segment !== "string" && !before.some((each) => typeof each !== "string" && each.id === segment.id),
		);
		return added[0]?.id ?? null;
	}

	/**
	 * Presses the chip with `id`, using a mouse click on desktop or a finger press on phone. The finger rests for
	 * `FINGER_MS` so the composer's own selection of a pressed chip has time to show and be announced.
	 */
	async press(id: string): Promise<void> {
		const selector = `[data-chip-id="${id}"] [data-chip-kind]`;
		if (this.look === "desktop") {
			await this.browser.click(selector);
			return;
		}
		await this.browser.evaluate(
			`document.querySelector('[data-chip-id="${id}"]').scrollIntoView({ block: "nearest" })`,
		);
		const box = await this.browser.box(selector);
		const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
		await this.browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
		await new Promise((resolve) => setTimeout(resolve, FINGER_MS));
		await this.browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
	}

	/** Types `text` at the caret, one key press per character. */
	async type(text: string): Promise<void> {
		for (const character of text) {
			if (character === "\n") {
				await this.#key("Enter", "Enter", 13, { text: "\r" });
				continue;
			}
			await this.#key(character, `Key${character.toUpperCase()}`, character.toUpperCase().charCodeAt(0), {
				text: character,
			});
		}
	}

	/** Undoes the last edit with Ctrl+Z in the field. */
	undo(): Promise<void> {
		return this.#key("z", "KeyZ", 90, { ctrl: true });
	}

	/** Presses Backspace in the field. */
	backspace(): Promise<void> {
		return this.#key("Backspace", "Backspace", 8);
	}

	/** Moves the caret to the end of the field, as Ctrl+End does, without pressing a chip. */
	async caretToEnd(): Promise<void> {
		await this.browser.evaluate(`document.querySelector('${FIELD}').focus()`);
		await this.#key("End", "End", 35, { ctrl: true });
	}

	/** Clicks or taps the transcript above the conversation so the field loses focus. */
	async blur(): Promise<void> {
		const at = await this.browser.evaluate<{ x: number; y: number }>(
			`(() => { const r = document.querySelector('${TRANSCRIPT}').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 24 }; })()`,
		);
		if (this.look === "desktop") {
			for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
				await this.browser.call("Input.dispatchMouseEvent", {
					type,
					...at,
					button: "left",
					buttons: 1,
					clickCount: 1,
				});
			}
		} else {
			await this.browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
			await this.browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
		}
		await this.waitFor(
			"the field to lose the focus",
			() => this.focused(),
			(focused) => !focused,
		);
	}

	/** Clicks Send and waits for the message to appear in the conversation. */
	async send(): Promise<void> {
		const before = await this.browser.evaluate<number>(`document.querySelectorAll('${USER_ROW}').length`);
		await this.browser.click(SEND);
		await this.waitFor(
			"the sent message to show",
			() => this.browser.evaluate<number>(`document.querySelectorAll('${USER_ROW}').length`),
			(rows) => rows > before,
		);
	}

	/** Waits for the agent's answer to the last message and returns its text. */
	async answer(): Promise<string> {
		await this.browser.wait(`document.querySelector('${ANSWER}') !== null`);
		return await this.browser.text(ANSWER);
	}

	/** Clicks Quote under the agent's answer and waits for the quote to appear in the field. */
	async quoteAnswer(): Promise<void> {
		const before = await this.draft();
		await this.browser.click(QUOTE);
		await this.waitFor(
			"the quote to reach the draft",
			() => this.draft(),
			(draft) => JSON.stringify(draft) !== JSON.stringify(before),
		);
	}

	/** Reloads the page and waits for the composer to render again. */
	async reload(): Promise<void> {
		await this.browser.reload();
		await this.browser.wait(`document.querySelector('${FIELD}[contenteditable="true"]') !== null`);
		await this.#watchAnnouncements();
		await this.#watchSelectionStarts();
	}

	/** Types `@`, waits for the picker's first option, and selects it with Enter. */
	async mention(): Promise<void> {
		await this.caretToEnd();
		await this.type("@");
		await this.browser.wait(`document.querySelector('[role="option"]') !== null`);
		await this.#key("Enter", "Enter", 13, { text: "\r" });
		await this.waitFor(
			"the mention to become a chip",
			() => this.chips(),
			(chips) => chips.some((chip) => chip.kind === "mention"),
		);
	}

	/** Drags the chip with `id` to just after the text `marker` in the field using the mouse. */
	async dragChipAfter(id: string, marker: string): Promise<void> {
		const from = await this.browser.box(`[data-chip-id="${id}"] [data-chip-kind]`);
		const to = await this.browser.evaluate<{ x: number; y: number }>(
			`(() => { const walker = document.createTreeWalker(document.querySelector('${FIELD}'), NodeFilter.SHOW_TEXT); let last = null; for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) if (node.data.includes(${JSON.stringify(marker)})) last = node; if (last === null) throw new Error("no words ${marker} in the field"); const range = document.createRange(); range.setStart(last, last.data.length); range.setEnd(last, last.data.length); const r = range.getBoundingClientRect(); return { x: r.right + 2, y: r.top + r.height / 2 }; })()`,
		);
		const start = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
		const mouse = (type: string, at: { x: number; y: number }) =>
			this.browser.call("Input.dispatchMouseEvent", { type, ...at, button: "left", buttons: 1, clickCount: 1 });
		// The editor marks a chip draggable once the pointer is over it, so move the pointer there first.
		await mouse("mouseMoved", start);
		await mouse("mouseMoved", start);
		await mouse("mousePressed", start);
		for (let step = 1; step <= 12; step++) {
			await mouse("mouseMoved", {
				x: start.x + ((to.x - start.x) * step) / 12,
				y: start.y + ((to.y - start.y) * step) / 12,
			});
			await new Promise((resolve) => setTimeout(resolve, 20));
		}
		await mouse("mouseReleased", to);
	}

	/** Attaches a file named `name` with `contents` through the composer's file input, as the file picker does. */
	async attach(name: string, contents: string): Promise<void> {
		const file = join(tmpdir(), `verify-${process.pid}-${name}`);
		await writeFile(file, contents);
		const { root } = (await this.browser.call("DOM.getDocument", { depth: 0 })) as {
			readonly root: { readonly nodeId: number };
		};
		const { nodeId } = (await this.browser.call("DOM.querySelector", {
			nodeId: root.nodeId,
			selector: 'input[type="file"]',
		})) as { readonly nodeId: number };
		await this.browser.call("DOM.setFileInputFiles", { nodeId, files: [file] });
	}

	// ---- What the page and the server show

	/** Returns the chips in the field in order. */
	chips(): Promise<Chip[]> {
		return this.browser.evaluate<Chip[]>(
			`[...document.querySelectorAll('${HOSTS}')].map((host) => { const chip = host.querySelector('[data-chip-kind]'); return { id: host.getAttribute('data-chip-id') ?? "", kind: chip?.getAttribute("data-chip-kind") ?? "", label: (host.querySelector("[data-chip-content]") ?? chip)?.textContent?.replace(/\\s+/g, " ").trim() ?? "" }; })`,
		);
	}

	/** Returns the draft stored for this session, as its words and chips. */
	draft(): Promise<Segment[]> {
		return this.browser.evaluate<Segment[]>(
			`(() => { const key = Object.keys(localStorage).find((k) => k.includes(":pi.transcript.draft:") && k.includes(${JSON.stringify(this.session)})); return key === undefined ? [] : (JSON.parse(localStorage.getItem(key)).value ?? []); })()`,
		);
	}

	/** Returns the text shown in the field. */
	fieldText(): Promise<string> {
		return this.browser.evaluate<string>(`document.querySelector('${FIELD}').innerText`);
	}

	/** Returns whether a chip in the field is selected for removal. */
	armed(): Promise<boolean> {
		return this.browser.evaluate<boolean>(`document.querySelector('${FIELD}').hasAttribute("data-chip-armed")`);
	}

	/** Returns whether the field has keyboard focus. */
	focused(): Promise<boolean> {
		return this.browser.evaluate<boolean>(`document.activeElement === document.querySelector('${FIELD}')`);
	}

	/** Returns where the caret is in the field. */
	caret(): Promise<Caret> {
		return this.browser.evaluate<Caret>(
			`(() => { const field = document.querySelector('${FIELD}'); const selection = document.getSelection(); if (selection === null || selection.rangeCount === 0) return { collapsed: false, inField: false, after: -1 }; const range = selection.getRangeAt(0); const tail = document.createRange(); tail.selectNodeContents(field); tail.setStart(range.endContainer, range.endOffset); return { collapsed: selection.isCollapsed, inField: field.contains(range.commonAncestorContainer), after: tail.toString().length }; })()`,
		);
	}

	/** Returns every text the live region has announced since the page opened, in order. */
	announcements(): Promise<string[]> {
		return this.browser.evaluate<string[]>(`window.__announcements ?? []`);
	}

	/** Returns how many browser text selections have started since the page opened. */
	selectionStarts(): Promise<number> {
		return this.browser.evaluate<number>(`window.__selectionStarts ?? 0`);
	}

	/** Returns the composer's controls row, with the Attach and Send boxes and the button labels. */
	layout(): Promise<Layout> {
		return this.browser.evaluate<Layout>(
			`(() => { const box = (selector) => { const r = document.querySelector(selector)?.getBoundingClientRect(); return r === undefined ? null : [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; }; return { attach: box('${ATTACH}'), send: box('${SEND}'), buttons: [...document.querySelectorAll('[data-composer-field] button')].map((button) => button.getAttribute("aria-label")) }; })()`,
		);
	}

	/** Returns the text of the reader's own messages as shown in the conversation. */
	userMessages(): Promise<string[]> {
		return this.browser.evaluate<string[]>(
			`[...document.querySelectorAll('${USER_ROW}')].map((row) => [...row.querySelectorAll("p")].map((p) => p.textContent).join("\\n"))`,
		);
	}

	/**
	 * Returns the text of the reader's own messages as stored in the session. It reads as the reader over their own
	 * client, because the server's own principal cannot read conversations.
	 */
	async storedMessages(): Promise<string[]> {
		const client = await this.page.server.client(this.page.as, context);
		try {
			return await client.root(async (ctx) => {
				const things = await ctx.get(ThingsList, { workspace: this.session, kind: AgentKind.name, from: "" });
				const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent's row", ctx)))
					.rows;
				const agent = await ctx.get(AgentKind.contract, { workspace: this.session, thing: idOf(AgentKind, row!)! });
				const main = (await until(agent.main, (key) => key !== null, within("the main conversation", ctx)))!;
				const read = withTicks(
					await ctx.get(AgentConversation, { session: this.session, conversation: main }),
					"read",
				)!;
				const view = (await until(
					read.view,
					(seen) =>
						(seen as ConversationView | null)?.entries.some((entry) => entry.kind === INPUT_ENTRY) === true,
					within("the stored message", ctx),
				)) as ConversationView;
				return view.entries.filter((entry) => entry.kind === INPUT_ENTRY).map(saidOf);
			}, context);
		} finally {
			await client.close(context);
		}
	}

	/** Returns whether the plugin's hidden span is in the page. */
	pluginInPage(): Promise<boolean> {
		return this.browser.evaluate<boolean>(`document.querySelector('${PLUGIN_MARK}') !== null`);
	}

	// ---- Evidence

	/** Records what a step observed, taking a screenshot when `shot` names one. */
	async note(step: string, observed?: Record<string, unknown>, shot?: string): Promise<void> {
		const record: Step = {
			step,
			...(observed === undefined ? {} : { observed }),
			...(shot === undefined ? {} : { shot }),
		};
		this.#steps.push(record);
		if (shot !== undefined) {
			this.#shots += 1;
			const file = `${this.#shots}-${shot}.png`;
			await this.browser.screenshot(join(VERIFY_DIR, "cases", this.#file, file));
			(this.#steps[this.#steps.length - 1] as { shot?: string }).shot = file;
		}
	}

	/** Fails if the page or server logged any error. */
	async expectClean(): Promise<void> {
		const errors = [...this.browser.errors, ...this.page.server.errors.map(String), ...this.page.server.pageErrors];
		assert.deepEqual(errors, [], "the page and the server logged no error");
	}

	/** Writes the journey's record and closes the page and server. */
	async close(): Promise<void> {
		await mkdir(join(VERIFY_DIR, "cases"), { recursive: true });
		await writeFile(
			join(VERIFY_DIR, "cases", `${this.#file}.json`),
			`${JSON.stringify(
				{
					case: `${this.id} [${this.look}]`,
					plugin: this.plugin,
					look: this.look,
					session: this.session,
					steps: this.#steps,
				},
				null,
				2,
			)}\n`,
		);
		await this.page.close(context);
	}

	/** Returns the evidence file name, `<id>-<look>` with `-off` added when the plugin is off. */
	get #file(): string {
		return `${this.id}-${this.look}${this.plugin ? "" : "-off"}`;
	}

	/** Waits until `read` returns a value accepted by `done`. The case timeout is the only deadline, and it reports `what` if reached. */
	async waitFor<T>(what: string, read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
		for (;;) {
			if (this.#signal?.aborted === true) {
				// The case timed out. The runner reports the timeout, and this line names what was being waited for.
				console.error(`${this.id} [${this.look}]: stopped waiting for ${what}`);
				throw new Error(`stopped waiting for ${what}`);
			}
			const value = await read();
			if (done(value)) return value;
			await new Promise((resolve) => setTimeout(resolve, 20));
		}
	}

	/**
	 * Starts recording every text the page's live region receives. A step that should announce nothing can then be
	 * checked without waiting for an announcement that never comes.
	 */
	async #watchAnnouncements(): Promise<void> {
		await this.browser.evaluate(
			`(() => { const seen = []; const record = () => { const text = document.querySelector('${ANNOUNCER}')?.textContent ?? ""; if (text !== "" && seen[seen.length - 1] !== text) seen.push(text); }; new MutationObserver(record).observe(document.body, { childList: true, characterData: true, subtree: true }); window.__announcements = seen; })()`,
		);
	}

	/**
	 * Starts counting `selectstart` events fired by the browser. A touch press left to the browser starts its own
	 * selection of a chip, and the composer prevents that. A plugin that intercepts the press must prevent it too.
	 */
	async #watchSelectionStarts(): Promise<void> {
		await this.browser.evaluate(
			`(() => { window.__selectionStarts = 0; document.addEventListener("selectstart", () => { window.__selectionStarts += 1; }, true); })()`,
		);
	}

	/** Presses and releases one key. `ctrl` holds Control, and `commands` names browser commands to trigger. */
	async #key(
		key: string,
		code: string,
		virtual: number,
		options: { readonly ctrl?: boolean; readonly text?: string; readonly commands?: readonly string[] } = {},
	): Promise<void> {
		const event = {
			key,
			code,
			windowsVirtualKeyCode: virtual,
			modifiers: options.ctrl === true ? 2 : 0,
			...(options.text === undefined ? {} : { text: options.text }),
			...(options.commands === undefined ? {} : { commands: [...options.commands] }),
		};
		await this.browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...event });
		await this.browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...event });
	}
}

/** Returns the text of a stored input entry without the sender block and mention expansions. */
function saidOf(entry: EntryRecord): string {
	const message = entry.model?.[0];
	if (message === undefined || !("content" in message) || !Array.isArray(message.content)) return "";
	const parts = saidParts(message.content as readonly { readonly type: string; readonly text?: string }[], entry);
	return parts.flatMap((part) => (part.type === "text" ? [part.text ?? ""] : [])).join("\n\n");
}

/**
 * Copies the plugin's sources into the server's user root and applies them. `node_modules` is skipped so the server
 * resolves React, Elanor and Pi Roam's API from its own copy, as it does for an installed plugin.
 */
async function stagePlugin(server: TestServer): Promise<void> {
	const staged = join(server.userRoot, PLUGIN_NAME);
	await cp(PLUGIN_ROOT, staged, {
		recursive: true,
		filter: (from) => {
			const top = relative(PLUGIN_ROOT, from).split(sep)[0] ?? "";
			return top === "" || (!NOT_SOURCES.has(top) && !top.startsWith("."));
		},
	});
	const applied = await server.apply(context);
	const failed = applied.steps.flatMap((step) =>
		step.hosts
			.filter((host) => host.kind !== "reloaded" || host.report.failed.length > 0)
			.map((host) => `${step.name}/${host.host}`),
	);
	if (failed.length > 0 || applied.stopped !== undefined) {
		throw new Error(
			`the plugin did not roll out to ${failed.join(", ") || applied.stopped?.step}: ${JSON.stringify(applied)}`,
		);
	}
}
