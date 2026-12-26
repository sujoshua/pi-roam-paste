// Helpers for the page tests. They mount the real transcript composer on page stand-ins,
// paste text, read the stored draft, and simulate browser steps that jsdom lacks,
// such as caret placement and `beforeinput` Backspace.
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { SendPart } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, ids, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { useComponent } from "@earendil-works/pi-roam/v1/web";
import { Composer, type ComposerProps } from "@earendil-works/pi-roam/v1/web/transcript";
import web from "../web.tsx";

export { DESKTOP, PHONE, type Viewport };

/** The signed-in person used by the page stand-ins, and the workspace the composer writes to. */
export const PERSON = ids.person("anna");
export const WORKSPACE = ids.workspace("pi");
/** The draft key used by the test composer. */
export const DRAFT = "paste-editor-draft";

/** Returns the localStorage key where a draft's words are stored. */
export function draftKey(draft: string = DRAFT): string {
	return `pi.page-slot:${PERSON}:pi.transcript.draft:${PERSON}:${draft}`;
}

/** A page with the real transcript composer mounted, plus what the tests read from it. */
export type Opened = {
	readonly page: PageStandIns;
	/** All sends made by the composer, each as its sent parts. */
	readonly sent: SendPart[][];
	/** The editable prompt field (`role="textbox"`, named "Message"). */
	readonly prompt: HTMLElement;
	readonly draft: string;
};

/** Resolves the real transcript `Composer` component and records each send. */
function ComposerUnderTest({ draft, sent }: { readonly draft: string; readonly sent: SendPart[][] }) {
	const RealComposer = useComponent(Composer);
	if (RealComposer === undefined) return null;
	const send: ComposerProps["send"] = async (parts) => {
		sent.push(parts.map((part) => (typeof part === "string" ? part : { ...part })));
	};
	return <RealComposer draft={draft} send={send} where={{ workspace: WORKSPACE }} />;
}

/** Opens a page on page stand-ins with the real composer mounted and the given options. */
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

/** Closes the page in `opened`. */
export function closeComposer(opened: Opened): Promise<void> {
	return opened.page.close(context);
}

/** Returns the `value` stored in the draft record, or `undefined` when no record exists. */
export function storedValue(draft: string = DRAFT): unknown {
	const raw = localStorage.getItem(draftKey(draft));
	if (raw === null) return undefined;
	return (JSON.parse(raw) as { readonly value: unknown }).value;
}

/** Builds a stored draft record for `value`, in the format the draft slot uses. */
export function storedRecord(value: unknown): string {
	return JSON.stringify({ version: 1, lastUse: 1, value, evict: "last" });
}

/** Returns `count` lines of text, each `<prefix> <n>`. */
export function lines(count: number, prefix = "line"): string {
	return Array.from({ length: count }, (_, index) => `${prefix} ${index + 1}`).join("\n");
}

/** Moves the caret to the end of `element`, as clicking or tapping the field does. */
export function caretAtEnd(element: HTMLElement): void {
	element.focus();
	const range = element.ownerDocument.createRange();
	range.selectNodeContents(element);
	range.collapse(false);
	const selection = element.ownerDocument.getSelection();
	selection?.removeAllRanges();
	selection?.addRange(range);
}

/** Dispatches a paste event carrying `text` on `element`. */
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

/** Moves the caret to the end of the prompt, pastes `text`, and lets React flush the update. */
export function pasteAtEnd(prompt: HTMLElement, text: string): void {
	caretAtEnd(prompt);
	paste(prompt, text);
}

/** Dispatches the `beforeinput` Backspace event at the field's caret, as a real browser does. */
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

/** Returns the paste chip elements in the prompt, in DOM order. */
export function pasteHosts(): HTMLElement[] {
	return [...document.querySelectorAll<HTMLElement>("[data-chip-id]")].filter(
		(host) => host.querySelector('[data-chip-kind="paste"]') !== null,
	);
}
