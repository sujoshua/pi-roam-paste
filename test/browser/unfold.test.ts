// Tests unfolding a pasted block in the real page with a real paste and press.
// The chip's text becomes ordinary words where it stood and stays that way.
// Cases run in both looks and expect no page or server errors.
import assert from "node:assert/strict";
import { chipAt, journey, lines, type Segment, shape } from "./harness.ts";

/** Checks that the draft has `count` word segments and no chip. */
const words = (count: number) => (draft: readonly Segment[]) =>
	draft.length === count && draft.every((each) => typeof each === "string");

journey("unfold-press", async (s) => {
	const original = lines(300);
	const id = await s.paste(original);
	assert.ok(id !== null, "the paste became a chip");
	const [chip] = await s.chips();
	await s.note("pasted", { chip, draft: shape(await s.draft()) }, "chip");
	assert.equal(chip?.id, id, "one chip, the pasted one");
	assert.equal(chip?.kind, "paste");
	assert.ok(chip?.label.includes("300 lines"), "the chip shows its line count");
	assert.deepEqual(shape(await s.draft()), [{ kind: "paste", label: "300 lines", text: original.length }]);

	await s.press(id);
	const draft = await s.waitFor("the chip to unfold", () => s.draft(), words(1));
	const seen = {
		draft: shape(draft),
		chips: (await s.chips()).length,
		focused: await s.focused(),
		armed: await s.armed(),
		caret: await s.caret(),
		// The field announces that a chip left about 200 ms after it goes, using the composer's own words.
		announced: await s.waitFor(
			"the field to announce the chip's removal",
			() => s.announcements(),
			(said) => said.length > 0,
		),
		fieldHead: (await s.fieldText()).slice(0, 40),
	};
	await s.note("pressed", seen, "unfolded");
	assert.deepEqual(draft, [original], "the draft holds the words");
	assert.equal(seen.chips, 0, "no chip is left");
	assert.equal(seen.focused, true, "the field has the focus");
	assert.equal(seen.armed, false, "the chip was not left selected");
	assert.deepEqual(
		seen.caret,
		{ collapsed: true, inField: true, after: 0 },
		"the caret is a caret at the end of the words",
	);
	assert.deepEqual(
		seen.announced,
		["Removed 300 lines"],
		"the field says the chip was removed, and not that it was selected",
	);
	assert.ok(seen.fieldHead.startsWith("line 1\nline 2"), "the field shows the words");

	await s.type("x");
	const typed = await s.waitFor("the typed letter to land", () => s.draft(), words(1));
	await s.note("typed", { draft: shape(typed) });
	assert.deepEqual(typed, [`${original}x`], "typing goes on at the caret");
});

journey("unfold-in-place", async (s) => {
	const original = lines(12, "original");
	await s.caretToEnd();
	await s.type("before ");
	const id = await s.paste(original);
	assert.ok(id !== null, "the paste became a chip");
	await s.caretToEnd();
	await s.type(" after");
	const before = await s.draft();
	await s.note("around the chip", { draft: shape(before) }, "chip");
	assert.equal(before.length, 3, "words, the chip, words");
	await s.press(id);
	const draft = await s.waitFor("the chip to unfold", () => s.draft(), words(1));
	await s.note("pressed", { draft: shape(draft) }, "unfolded");
	assert.deepEqual(draft, [`before ${original} after`], "the words around it stay where they were");
});

journey("unfold-one-of-two", async (s) => {
	const first = lines(12, "first");
	const second = lines(12, "second");
	const firstId = await s.paste(first);
	const secondId = await s.paste(second);
	assert.ok(firstId !== null && secondId !== null, "two pastes became two chips");
	await s.note("two chips", { chips: await s.chips() }, "chips");
	await s.press(secondId);
	const draft = await s.waitFor(
		"the pressed chip to unfold",
		() => s.draft(),
		(each) => each.length === 2 && typeof each[1] === "string",
	);
	await s.note("pressed the second", { draft: shape(draft) }, "unfolded");
	assert.equal(chipAt(draft, 0).id, firstId, "the other chip keeps its id");
	assert.equal(draft[1], second, "only the pressed one unfolded");
});

journey("unfold-stays", async (s) => {
	const original = lines(12, "stays");
	const id = await s.paste(original);
	assert.ok(id !== null, "the paste became a chip");
	await s.press(id);
	await s.waitFor("the chip to unfold", () => s.draft(), words(1));
	await s.blur();
	const draft = await s.draft();
	await s.note(
		"blurred",
		{ draft: shape(draft), chips: (await s.chips()).length, focused: await s.focused() },
		"blurred",
	);
	assert.deepEqual(draft, [original], "the words stay after the field loses the focus");
	assert.equal((await s.chips()).length, 0, "nothing folded back");
});

journey("unfold-boundary", async (s) => {
	const prefix = lines(10, "中😀e\u0301");
	assert.equal(await s.paste(prefix), null, "ten lines stay plain words");
	assert.deepEqual(await s.draft(), [prefix], "the field holds the ten lines");

	const raw = `${lines(10, "  原文\t")}\n`;
	const id = await s.paste(raw);
	assert.ok(id !== null, "a final newline makes the next paste an eleven-line chip");
	const before = await s.draft();
	await s.note("pasted", { raw, draft: shape(before) }, "chip");
	assert.equal(chipAt(before, 1).id, id);
	assert.equal(chipAt(before, 1).text, raw, "the chip keeps the spaces, tab and final newline");

	await s.caretToEnd();
	await s.type(" tail");
	await s.waitFor(
		"the suffix to reach the draft",
		() => s.draft(),
		(draft) => draft.includes(" tail"),
	);
	await s.blur();
	assert.equal(await s.focused(), false, "the field starts the press without focus");
	await s.press(id);
	const unfolded = await s.waitFor("the chip to unfold after blur", () => s.draft(), words(1));
	await s.note("unfolded", { draft: shape(unfolded), focused: await s.focused() }, "unfolded");
	assert.deepEqual(unfolded, [`${prefix}${raw} tail`], "the words keep their exact contents in place");
	assert.equal(await s.focused(), true, "the press puts focus back in the field");

	await s.type("x");
	const edited = await s.waitFor("x to land before the suffix", () => s.draft(), words(1));
	await s.note("typed", { draft: shape(edited) });
	assert.deepEqual(edited, [`${prefix}${raw}x tail`], "x lands at the end of the unfolded text, before the suffix");
});

journey("unfold-undo", async (s) => {
	const original = lines(12, "undo");
	const id = await s.paste(original);
	assert.ok(id !== null, "the paste became a chip");
	await s.press(id);
	await s.waitFor("the chip to unfold", () => s.draft(), words(1));
	await s.undo();
	const draft = await s.waitFor(
		"the chip to come back",
		() => s.draft(),
		(each) => each.length === 1 && typeof each[0] !== "string",
	);
	await s.note("undone", { draft: shape(draft), chips: await s.chips() }, "chip-again");
	assert.equal(chipAt(draft, 0).id, id, "one undo takes the unfold back to the same chip");
	assert.equal(chipAt(draft, 0).text, original, "with its text");
});
