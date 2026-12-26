// Page-test helpers for the paste unfold: mount the real transcript composer on page stand-ins, paste texts, read the
// draft's stored record, and drive the browser-level steps jsdom has no part of (putting a caret in the field, the
// browser's `beforeinput` Backspace, the undo key).
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { SendPart } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, ids, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { useComponent } from "@earendil-works/pi-roam/v1/web";
import { Composer, type ComposerProps } from "@earendil-works/pi-roam/v1/web/transcript";
import web from "../web.tsx";

export { DESKTOP, PHONE, type Viewport };

/** The page's signed-in person (page stand-ins' default) and the workspace the composer writes in. */
export const PERSON = ids.person("anna");
export const WORKSPACE = ids.workspace("pi");
/** The draft key the tests' composer writes under. */
export const DRAFT = "paste-editor-draft";

/** The storage key a draft's words live under: the draft slot (`pi.transcript.draft`), person and draft key. */
export function draftKey(draft: string = DRAFT): string {
	return `pi.page-slot:${PERSON}:pi.transcript.draft:${PERSON}:${draft}`;
}

/** A page with the real transcript composer mounted, and what the test reads of it. */
export type Opened = {
	readonly page: PageStandIns;
	/** Every send the composer made, its parts as sent. */
	readonly sent: SendPart[][];
	/** The composer's prompt (the editable field, `role="textbox"`, named "Message"). */
	readonly prompt: HTMLElement;
	readonly draft: string;
};

/** A composer under test: resolves the real transcript `Composer` token and records each send. */
function ComposerUnderTest({ draft, sent }: { readonly draft: string; readonly sent: SendPart[][] }) {
	const RealComposer = useComponent(Composer);
	if (RealComposer === undefined) return null;
	const send: ComposerProps["send"] = async (parts) => {
		sent.push(parts.map((part) => (typeof part === "string" ? part : { ...part })));
	};
	return <RealComposer draft={draft} send={send} where={{ workspace: WORKSPACE }} />;
}

/** Opens a page on page stand-ins with the real composer mounted, at `options`. */
export async function openComposer(
	options: {
		readonly viewport?: Viewport;
		readonly storage?: Readonly<Record<string, string>>;
		readonly draft?: string;
	} = {},
): Promise<Opened> {
	const draft = options.draft ?? DRAFT;
	const sent: SendPart[][] = [];
	const page = await pageStandIns(
		{
			as: { person: PERSON, name: "Anna" },
			builtIns: ["things", "transcript", "mentions", "preferences"],
			facets: [{ name: "joshua.paste-editor", facet: web }],
			address: "/",
			viewport: options.viewport ?? DESKTOP,
			...(options.storage === undefined ? {} : { storage: options.storage }),
		},
		context,
	);
	try {
		page.render(<ComposerUnderTest draft={draft} sent={sent} />);
		const prompt = await page.screen.findByRole("textbox", { name: "Message" });
		return { page, sent, prompt: prompt as HTMLElement, draft };
	} catch (error) {
		await page.close(context);
		throw error;
	}
}

/** Closes `opened`'s page. */
export function closeComposer(opened: Opened): Promise<void> {
	return opened.page.close(context);
}

/** The value of the draft's stored record (its `value`), or `undefined` when no record is stored. */
export function storedValue(draft: string = DRAFT): unknown {
	const raw = localStorage.getItem(draftKey(draft));
	if (raw === null) return undefined;
	return (JSON.parse(raw) as { readonly value: unknown }).value;
}

/** A stored draft record for `value`, as the draft slot stores one. */
export function storedRecord(value: unknown): string {
	return JSON.stringify({ version: 1, lastUse: 1, value, evict: "last" });
}

/** `lines` lines of text: each line `<prefix> <n>`. */
export function lines(count: number, prefix = "line"): string {
	return Array.from({ length: count }, (_, index) => `${prefix} ${index + 1}`).join("\n");
}

/** Puts the caret at the end of `element`'s contents (the caret a click or a tap into the field puts there). */
export function caretAtEnd(element: HTMLElement): void {
	element.focus();
	const range = element.ownerDocument.createRange();
	range.selectNodeContents(element);
	range.collapse(false);
	const selection = element.ownerDocument.getSelection();
	selection?.removeAllRanges();
	selection?.addRange(range);
}

/** Dispatches a paste of `text` on `element`, as a browser's paste event carries it. */
export function paste(element: HTMLElement, text: string): void {
	const event = new element.ownerDocument.defaultView!.Event("paste", { bubbles: true, cancelable: true });
	Object.defineProperty(event, "clipboardData", {
		value: {
			files: [],
			getData: (type: string) => (type === "text/plain" ? text : ""),
		},
	});
	element.dispatchEvent(event);
}

/** Pastes `text` at the end of the prompt: a caret there first, then the paste event; React flushes after. */
export function pasteAtEnd(prompt: HTMLElement, text: string): void {
	caretAtEnd(prompt);
	paste(prompt, text);
}

/** The browser's Backspace beforeinput at the field's caret (what the editor acts on in a real browser). */
export function backspace(prompt: HTMLElement): void {
	const InputEventCtor = prompt.ownerDocument.defaultView!.InputEvent;
	prompt.dispatchEvent(
		new InputEventCtor("beforeinput", {
			inputType: "deleteContentBackward",
			bubbles: true,
			cancelable: true,
		}),
	);
}

/** The paste chips' hosts in the prompt, in DOM order. */
export function pasteHosts(): HTMLElement[] {
	return [...document.querySelectorAll<HTMLElement>("[data-chip-id]")].filter(
		(host) => host.querySelector('[data-chip-kind="paste"]') !== null,
	);
}
