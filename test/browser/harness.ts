// The browser tier's harness (`npm run test:browser`): Pi Roam's real server with this plugin staged in, a session page
// signed in as its owner, and the composer's steps as a person makes them — a clipboard paste, a mouse click or a
// finger's press, keys. Every observation is a plain value read from the page or the server, never an element. No step
// waits by the clock: each waits for what it did, and the case's timeout is the only deadline. Two gestures are paced
// as a hand paces them: a finger rests on a chip (`FINGER_MS`), and a mouse drag moves in steps.
//
// The repository root cannot be the server's tested root: it holds `node_modules/@earendil-works/pi-roam/plugins`, the
// built-ins the server itself runs, and a plugin never lies inside another. The harness copies the plugin's sources
// into the server's user root instead and applies them there, as a Pi loads a plugin of its own. The run's evidence
// goes under the machine's temporary directory, not into the repository: a Pi that has the folder installed watches
// every file in it.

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

/** The two looks a journey runs in: a desktop with a mouse, a phone with a finger. */
export type Look = "desktop" | "phone";

/** A chip in the field, as the page shows it. */
export type Chip = { readonly id: string; readonly kind: string; readonly label: string };

/** A segment of the stored draft: words, or a chip as the draft stores it. */
export type Segment =
	| string
	| { readonly kind: string; readonly id?: string; readonly label?: string; readonly text?: string };

/** Where the caret is in the field: whether it is a caret and not a range, and how many characters follow it. */
export type Caret = { readonly collapsed: boolean; readonly inField: boolean; readonly after: number };

/** The composer's controls row as it lies on the page: each button's box (left, top, width, height) and the labels. */
export type Layout = {
	readonly attach: readonly number[] | null;
	readonly send: readonly number[] | null;
	readonly buttons: readonly (string | null)[];
};

/** What a journey's step recorded. */
type Step = { readonly step: string; readonly observed?: Record<string, unknown>; readonly shot?: string };

/** How a journey is run: its id (the name its case carries), the looks it runs in, and what it starts with. */
export type JourneyOptions = {
	readonly id: string;
	readonly look: Look;
	/** Whether the plugin is staged in (on by default); a journey that compares with the built-in turns it off. */
	readonly plugin?: boolean;
	/** The agent's answers, in turn (the last repeats): one short sentence by default. */
	readonly answers?: readonly string[];
};

const PLUGIN_ROOT = fileURLToPath(new URL("../../", import.meta.url));
const PLUGIN_NAME = "joshua.paste-editor";
/** The plugin's own top folders that are none of it: dependencies and tests. */
const NOT_SOURCES = new Set(["node_modules", "test"]);
/** Where this run's evidence goes: the runner's directory, or one of this process's own. */
const VERIFY_DIR =
	process.env.PI_ROAM_VERIFY_DIR ??
	join(
		tmpdir(),
		"pi-roam-paste-evidence",
		"verify",
		`${new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "")}-${process.pid}`,
	);

// The page's handles: the data attributes the built-in composer and transcript draw.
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
/** How long a finger rests on a chip: a slow tap, short of the system's long press. */
const FINGER_MS = 300;

/** `count` lines of text, each `<prefix> <n>`. */
export function lines(count: number, prefix = "line"): string {
	return Array.from({ length: count }, (_, index) => `${prefix} ${index + 1}`).join("\n");
}

/** A draft's shape, without the ids and texts a second run makes different: what comparing two runs needs. */
export function shape(draft: readonly Segment[]): readonly unknown[] {
	return draft.map((segment) =>
		typeof segment === "string"
			? { words: segment.length }
			: { kind: segment.kind, label: segment.label, text: segment.text?.length },
	);
}

/** What a journey or a comparison starts with, beside its id and look. */
export type Start = Omit<JourneyOptions, "id" | "look">;

/**
 * Registers `run` as the case `<id> [<look>]` in each of `looks`: a server, a page and a session of its own per case.
 * The case fails when `run` throws, when the page or the server logged an error, or when it times out.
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
 * Registers `observe` as the case `<id> [<look>]` in each of `looks`, run twice: once without the plugin and once with
 * it. `observe` answers what it saw, as plain values without the ids a second run makes different; the case fails
 * unless both runs saw the same. Each run records its own evidence, so `observe` notes its steps on the session.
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

/** The chip the draft holds at `at`, failing when it holds words or nothing there. */
export function chipAt(draft: readonly Segment[], at: number): Exclude<Segment, string> {
	const segment = draft[at];
	assert.ok(segment !== undefined && typeof segment !== "string", `the draft holds a chip at ${at}`);
	return segment;
}

/** Registers one case: `body` gets the signal that ends with the case (a timeout's included), and whatever it throws. */
function caseOf(name: string, body: (signal: AbortSignal) => Promise<void>): void {
	it(name, async (t) => {
		await body(t.signal);
	});
}

/** A session page with its composer, and the steps a person takes there. */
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
	 * Opens a session page: Pi Roam's server on a data directory of its own, the plugin staged in and applied (unless
	 * `plugin: false`), a session whose agent answers with `answers`, and a page signed in as the machine's owner.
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
			// The field and its controls are all there: with the plugin in, the composer's parts arrive a render later.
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
	 * Puts `text` on the clipboard and pastes it at the end of the field with the keyboard's paste (Ctrl+V, a phone
	 * with a keyboard). Answers the id of the chip it became, or `null` when it stayed words.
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
	 * Presses the chip with `id`: a mouse click on a desktop, a finger's press on a phone. The finger rests for a
	 * moment (`FINGER_MS`), long enough for the composer's own selection of a pressed chip to show and be announced.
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

	/** Types `text` at the caret, one key press a character. */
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

	/** The keyboard's undo (Ctrl+Z) in the field. */
	undo(): Promise<void> {
		return this.#key("z", "KeyZ", 90, { ctrl: true });
	}

	/** Backspace in the field. */
	backspace(): Promise<void> {
		return this.#key("Backspace", "Backspace", 8);
	}

	/** Puts the caret at the end of the field, as focusing it and pressing Ctrl+End does (never a press on a chip). */
	async caretToEnd(): Promise<void> {
		await this.browser.evaluate(`document.querySelector('${FIELD}').focus()`);
		await this.#key("End", "End", 35, { ctrl: true });
	}

	/** Clicks or taps the transcript above the conversation, so the field loses the focus. */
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

	/** Clicks Send and waits for the message to show in the conversation. */
	async send(): Promise<void> {
		const before = await this.browser.evaluate<number>(`document.querySelectorAll('${USER_ROW}').length`);
		await this.browser.click(SEND);
		await this.waitFor(
			"the sent message to show",
			() => this.browser.evaluate<number>(`document.querySelectorAll('${USER_ROW}').length`),
			(rows) => rows > before,
		);
	}

	/** Waits for the agent's answer to the last message and answers its text. */
	async answer(): Promise<string> {
		await this.browser.wait(`document.querySelector('${ANSWER}') !== null`);
		return await this.browser.text(ANSWER);
	}

	/** Clicks Quote under the agent's answer and waits for the quote to reach the field. */
	async quoteAnswer(): Promise<void> {
		const before = await this.draft();
		await this.browser.click(QUOTE);
		await this.waitFor(
			"the quote to reach the draft",
			() => this.draft(),
			(draft) => JSON.stringify(draft) !== JSON.stringify(before),
		);
	}

	/** Reloads the page and waits for the composer again. */
	async reload(): Promise<void> {
		await this.browser.reload();
		await this.browser.wait(`document.querySelector('${FIELD}[contenteditable="true"]') !== null`);
		await this.#watchAnnouncements();
		await this.#watchSelectionStarts();
	}

	/** Types `@`, waits for the picker's first option and takes it with Enter. */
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

	/** Drags the chip with `id` with the mouse to just after the words `marker` in the field. */
	async dragChipAfter(id: string, marker: string): Promise<void> {
		const from = await this.browser.box(`[data-chip-id="${id}"] [data-chip-kind]`);
		const to = await this.browser.evaluate<{ x: number; y: number }>(
			`(() => { const walker = document.createTreeWalker(document.querySelector('${FIELD}'), NodeFilter.SHOW_TEXT); let last = null; for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) if (node.data.includes(${JSON.stringify(marker)})) last = node; if (last === null) throw new Error("no words ${marker} in the field"); const range = document.createRange(); range.setStart(last, last.data.length); range.setEnd(last, last.data.length); const r = range.getBoundingClientRect(); return { x: r.right + 2, y: r.top + r.height / 2 }; })()`,
		);
		const start = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
		const mouse = (type: string, at: { x: number; y: number }) =>
			this.browser.call("Input.dispatchMouseEvent", { type, ...at, button: "left", buttons: 1, clickCount: 1 });
		// The editor marks a chip draggable once the pointer is over it: the pointer rests there first.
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

	/** Attaches a file of `contents` through the composer's file input, as the file picker does. */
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

	/** The chips in the field, in order. */
	chips(): Promise<Chip[]> {
		return this.browser.evaluate<Chip[]>(
			`[...document.querySelectorAll('${HOSTS}')].map((host) => { const chip = host.querySelector('[data-chip-kind]'); return { id: host.getAttribute('data-chip-id') ?? "", kind: chip?.getAttribute("data-chip-kind") ?? "", label: (host.querySelector("[data-chip-content]") ?? chip)?.textContent?.replace(/\\s+/g, " ").trim() ?? "" }; })`,
		);
	}

	/** The draft the page stored for this session: its segments, words and chips. */
	draft(): Promise<Segment[]> {
		return this.browser.evaluate<Segment[]>(
			`(() => { const key = Object.keys(localStorage).find((k) => k.includes(":pi.transcript.draft:") && k.includes(${JSON.stringify(this.session)})); return key === undefined ? [] : (JSON.parse(localStorage.getItem(key)).value ?? []); })()`,
		);
	}

	/** The text the field shows. */
	fieldText(): Promise<string> {
		return this.browser.evaluate<string>(`document.querySelector('${FIELD}').innerText`);
	}

	/** Whether a chip in the field is selected for removal (the field's `data-chip-armed`). */
	armed(): Promise<boolean> {
		return this.browser.evaluate<boolean>(`document.querySelector('${FIELD}').hasAttribute("data-chip-armed")`);
	}

	/** Whether the field has the keyboard focus. */
	focused(): Promise<boolean> {
		return this.browser.evaluate<boolean>(`document.activeElement === document.querySelector('${FIELD}')`);
	}

	/** Where the caret is in the field. */
	caret(): Promise<Caret> {
		return this.browser.evaluate<Caret>(
			`(() => { const field = document.querySelector('${FIELD}'); const selection = document.getSelection(); if (selection === null || selection.rangeCount === 0) return { collapsed: false, inField: false, after: -1 }; const range = selection.getRangeAt(0); const tail = document.createRange(); tail.selectNodeContents(field); tail.setStart(range.endContainer, range.endOffset); return { collapsed: selection.isCollapsed, inField: field.contains(range.commonAncestorContainer), after: tail.toString().length }; })()`,
		);
	}

	/** Every text the page's live region has announced since it opened, in order (the hints a screen reader hears). */
	announcements(): Promise<string[]> {
		return this.browser.evaluate<string[]>(`window.__announcements ?? []`);
	}

	/** How many times the browser started a selection of its own since the page opened (a `selectstart`). */
	selectionStarts(): Promise<number> {
		return this.browser.evaluate<number>(`window.__selectionStarts ?? 0`);
	}

	/** The composer's controls row: where Attach and Send lie, and the labels of the row's buttons. */
	layout(): Promise<Layout> {
		return this.browser.evaluate<Layout>(
			`(() => { const box = (selector) => { const r = document.querySelector(selector)?.getBoundingClientRect(); return r === undefined ? null : [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; }; return { attach: box('${ATTACH}'), send: box('${SEND}'), buttons: [...document.querySelectorAll('[data-composer-field] button')].map((button) => button.getAttribute("aria-label")) }; })()`,
		);
	}

	/** The text of each of the reader's own messages as the conversation shows them. */
	userMessages(): Promise<string[]> {
		return this.browser.evaluate<string[]>(
			`[...document.querySelectorAll('${USER_ROW}')].map((row) => [...row.querySelectorAll("p")].map((p) => p.textContent).join("\\n"))`,
		);
	}

	/**
	 * The text of each of the reader's own messages as the session's store holds them, read as the reader over a client
	 * of their own (the server's own principal reads no conversation).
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

	/** Whether the plugin's part is in the page (the hidden span it mounts beside Send). */
	pluginInPage(): Promise<boolean> {
		return this.browser.evaluate<boolean>(`document.querySelector('${PLUGIN_MARK}') !== null`);
	}

	// ---- Evidence

	/** Records what a step observed, with a screenshot of the page when `shot` names one. */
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

	/** Fails unless the page and the server logged no error. */
	async expectClean(): Promise<void> {
		const errors = [...this.browser.errors, ...this.page.server.errors.map(String), ...this.page.server.pageErrors];
		assert.deepEqual(errors, [], "the page and the server logged no error");
	}

	/** Writes the journey's record, and closes the page and the server. */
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

	/** The journey's name in the evidence: `<id>-<look>`, and `-off` for a run without the plugin. */
	get #file(): string {
		return `${this.id}-${this.look}${this.plugin ? "" : "-off"}`;
	}

	/** Waits for `read` to answer what `done` accepts. No deadline: the case's timeout ends it, naming `what`. */
	async waitFor<T>(what: string, read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
		for (;;) {
			if (this.#signal?.aborted === true) {
				// The case timed out: the runner reports the timeout, and this names what it was waiting for.
				console.error(`${this.id} [${this.look}]: stopped waiting for ${what}`);
				throw new Error(`stopped waiting for ${what}`);
			}
			const value = await read();
			if (done(value)) return value;
			await new Promise((resolve) => setTimeout(resolve, 20));
		}
	}

	/**
	 * Records from now on every text the page's live region takes: a step that should announce nothing can then be
	 * checked for that, without waiting for an announcement that must not come.
	 */
	async #watchAnnouncements(): Promise<void> {
		await this.browser.evaluate(
			`(() => { const seen = []; const record = () => { const text = document.querySelector('${ANNOUNCER}')?.textContent ?? ""; if (text !== "" && seen[seen.length - 1] !== text) seen.push(text); }; new MutationObserver(record).observe(document.body, { childList: true, characterData: true, subtree: true }); window.__announcements = seen; })()`,
		);
	}

	/**
	 * Counts from now on every `selectstart` the browser fires. A finger's press that is left to the browser starts
	 * its own selection of a chip. The composer prevents that, and so must a plugin that takes the press.
	 */
	async #watchSelectionStarts(): Promise<void> {
		await this.browser.evaluate(
			`(() => { window.__selectionStarts = 0; document.addEventListener("selectstart", () => { window.__selectionStarts += 1; }, true); })()`,
		);
	}

	/** Presses and releases one key, as the keyboard does; `ctrl` holds Control and `commands` names the browser's own. */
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

/** The text of a stored input entry: what its sender said, without the sender block and the mentions' expansions. */
function saidOf(entry: EntryRecord): string {
	const message = entry.model?.[0];
	if (message === undefined || !("content" in message) || !Array.isArray(message.content)) return "";
	const parts = saidParts(message.content as readonly { readonly type: string; readonly text?: string }[], entry);
	return parts.flatMap((part) => (part.type === "text" ? [part.text ?? ""] : [])).join("\n\n");
}

/**
 * Copies the plugin's sources into the server's user root and applies them. The copy leaves out `node_modules`: the
 * server resolves the plugin's imports of React, Elanor and Pi Roam's API from its own, as a Pi does for a plugin.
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
