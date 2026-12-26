// Unfolding a pasted block on the real transcript composer, on page stand-ins: a press on the chip puts its text into
// the field as words, where it is edited and sent as typed. Every test asserts what a person can observe (the parts
// sent, the stored draft, the DOM state) and ends with the page's errors empty. Run with `npm run test:page`.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { insertText } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import {
	backspace,
	caretAtEnd,
	closeComposer,
	draftKey,
	lines,
	type Opened,
	openComposer,
	pasteAtEnd,
	pasteHosts,
	storedRecord,
	storedValue,
} from "./helpers.tsx";

let opened: Opened | undefined;
afterEach(async () => {
	await closeComposer(opened!);
	opened = undefined;
});

/** Clicks the composer's Send button. */
async function send(current: Opened): Promise<void> {
	await current.page.user.click(document.querySelector("[data-composer-send]")!);
}

/** A stored paste chip, as the draft holds one. */
const chip = (id: string | null, text: string, label = "12 lines") => ({ kind: "paste", id, label, text });

it("unfolds a pasted block in place when its chip is pressed, and sends the text as typed", async () => {
	opened = await openComposer();
	const { page, prompt } = opened;
	const original = lines(300);
	pasteAtEnd(prompt, original);
	await waitFor(() => assert.equal(pasteHosts().length, 1, "the paste became one chip"));
	assert.ok(prompt.textContent?.includes("300 lines"), "the chip shows its line count");
	await page.user.click(pasteHosts()[0]!);
	await waitFor(() => assert.equal(pasteHosts().length, 0, "the chip unfolded"));
	assert.ok(document.activeElement === prompt, "the field has the focus");
	assert.deepEqual(storedValue(), [original], "the draft holds the words");
	insertText(prompt, " typed after");
	await waitFor(() => assert.deepEqual(storedValue(), [`${original} typed after`]));
	await send(opened);
	await waitFor(() => assert.equal(opened!.sent.length, 1));
	assert.deepEqual(opened.sent[0], [`${original} typed after`]);
	assert.deepEqual(page.errors, []);
});

it("unfolds the block where it stands, between the words around it", async () => {
	opened = await openComposer();
	const { page, prompt } = opened;
	const original = lines(12, "original");
	caretAtEnd(prompt);
	insertText(prompt, "before ");
	pasteAtEnd(prompt, original);
	await waitFor(() => assert.equal(pasteHosts().length, 1));
	caretAtEnd(prompt);
	insertText(prompt, " after");
	await page.user.click(pasteHosts()[0]!);
	await waitFor(() => assert.equal(pasteHosts().length, 0));
	assert.deepEqual(storedValue(), [`before ${original} after`]);
	assert.deepEqual(page.errors, []);
});

it("unfolds only the block that is pressed, of two", async () => {
	opened = await openComposer();
	const { page, prompt } = opened;
	const first = lines(12, "first");
	const second = lines(12, "second");
	pasteAtEnd(prompt, first);
	await waitFor(() => assert.equal(pasteHosts().length, 1));
	pasteAtEnd(prompt, second);
	await waitFor(() => assert.equal(pasteHosts().length, 2));
	const firstId = pasteHosts()[0]!.getAttribute("data-chip-id");
	await page.user.click(pasteHosts()[1]!);
	await waitFor(() => assert.equal(pasteHosts().length, 1, "one chip is left"));
	assert.deepEqual(storedValue(), [chip(firstId, first), second]);
	assert.deepEqual(page.errors, []);
});

it("leaves a quote chip alone when it is pressed", async () => {
	const quote = { kind: "quote", id: "quote:k", label: "quoted response", text: "quoted answer" };
	opened = await openComposer({ storage: { [draftKey()]: storedRecord([quote]) } });
	const { page, prompt } = opened;
	await waitFor(() => assert.equal(document.querySelectorAll("[data-chip-id]").length, 1));
	await page.user.click(document.querySelector<HTMLElement>("[data-chip-id]")!);
	await waitFor(() =>
		assert.ok(prompt.hasAttribute("data-chip-armed"), "the press selected it, as the composer does"),
	);
	assert.equal(document.querySelectorAll("[data-chip-id]").length, 1, "the quote chip is still there");
	assert.deepEqual(storedValue(), [quote]);
	assert.deepEqual(page.errors, []);
});

it("undo takes the unfold back to the chip in one step", async () => {
	opened = await openComposer();
	const { page, prompt } = opened;
	const original = lines(12, "original");
	pasteAtEnd(prompt, original);
	await waitFor(() => assert.equal(pasteHosts().length, 1));
	const id = pasteHosts()[0]!.getAttribute("data-chip-id");
	await page.user.click(pasteHosts()[0]!);
	await waitFor(() => assert.equal(pasteHosts().length, 0));
	await page.user.keyboard("{Control>}z{/Control}");
	await waitFor(() => assert.equal(pasteHosts().length, 1, "the chip is back"));
	assert.deepEqual(storedValue(), [chip(id, original)]);
	assert.deepEqual(page.errors, []);
});

it("keeps built-in behaviour: undo right after a paste gives the text as plain text", async () => {
	opened = await openComposer();
	const { page, prompt } = opened;
	const long = lines(12, "pasted");
	pasteAtEnd(prompt, long);
	await waitFor(() => assert.equal(pasteHosts().length, 1));
	await page.user.keyboard("{Control>}z{/Control}");
	await waitFor(() => assert.equal(pasteHosts().length, 0, "undo took the paste back"));
	assert.deepEqual(storedValue(), [long]);
	assert.deepEqual(page.errors, []);
});

it("keeps built-in behaviour: a paste chip takes two Backspaces", async () => {
	opened = await openComposer();
	const { page, prompt } = opened;
	pasteAtEnd(prompt, lines(12, "pasted"));
	await waitFor(() => assert.equal(pasteHosts().length, 1));
	caretAtEnd(prompt);
	backspace(prompt);
	await waitFor(() => assert.ok(prompt.hasAttribute("data-chip-armed"), "the first Backspace selects the chip"));
	assert.equal(pasteHosts().length, 1, "the first Backspace keeps it");
	backspace(prompt);
	await waitFor(() => assert.equal(pasteHosts().length, 0, "the second removes it"));
	assert.equal(storedValue(), undefined);
	assert.deepEqual(page.errors, []);
});

it("keeps built-in behaviour: Backspace on a mention chip turns it back into its text", async () => {
	const mention = { kind: "mention", id: "m1", label: "Anna", type: "acme.unknown", subject: {} };
	opened = await openComposer({ storage: { [draftKey()]: storedRecord([mention]) } });
	const { page, prompt } = opened;
	await waitFor(() => assert.equal(document.querySelectorAll("[data-chip-id]").length, 1));
	caretAtEnd(prompt);
	backspace(prompt);
	await waitFor(() => assert.equal(document.querySelectorAll("[data-chip-id]").length, 0));
	assert.deepEqual(storedValue(), ["@Anna"]);
	assert.ok(prompt.textContent?.includes("@Anna"));
	assert.deepEqual(page.errors, []);
});

it("keeps built-in behaviour: a quote chip takes two Backspaces", async () => {
	const quote = { kind: "quote", id: "quote:k", label: "quoted response", text: "quoted answer" };
	opened = await openComposer({ storage: { [draftKey()]: storedRecord([quote]) } });
	const { page, prompt } = opened;
	await waitFor(() => assert.equal(document.querySelectorAll("[data-chip-id]").length, 1));
	caretAtEnd(prompt);
	backspace(prompt);
	await waitFor(() => assert.ok(prompt.hasAttribute("data-chip-armed"), "the quote chip is selected"));
	assert.equal(document.querySelectorAll("[data-chip-id]").length, 1, "the first Backspace keeps it");
	backspace(prompt);
	await waitFor(() => assert.equal(document.querySelectorAll("[data-chip-id]").length, 0, "the second removes it"));
	assert.equal(storedValue(), undefined);
	assert.deepEqual(page.errors, []);
});
