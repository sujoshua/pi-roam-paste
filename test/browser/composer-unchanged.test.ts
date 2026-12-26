// The composer around a paste, without the plugin and with it: every built-in behaviour a person meets there shows the
// same in both runs, so the plugin's one change stays the press on a pasted block. Each case runs the same steps twice
// and compares what the page showed, without the ids a second run makes different. Every case runs in both looks,
// except the mouse drag, which a finger does not do.
import assert from "node:assert/strict";
import { chipAt, comparison, lines, type Segment, shape } from "./harness.ts";

const BOTH = ["desktop", "phone"] as const;
const PHONE = ["phone"] as const;
const DESKTOP = ["desktop"] as const;

/** Whether the draft holds `count` segments of words and no chip. */
const words = (count: number) => (draft: readonly Segment[]) =>
	draft.length === count && draft.every((each) => typeof each === "string");

comparison("unchanged-paste", async (s) => {
	const original = lines(300);
	assert.ok((await s.paste(original)) !== null, "the paste became a chip");
	const [chip] = await s.chips();
	await s.note("pasted", { chip }, "chip");
	const seen: Record<string, unknown> = {
		chip: { kind: chip?.kind, label: chip?.label },
		draft: shape(await s.draft()),
	};

	// Backspace after the chip selects it first; the second removes it.
	await s.caretToEnd();
	await s.backspace();
	const announced = await s.waitFor(
		"the selection to be announced",
		() => s.announcements(),
		(said) => said.length > 0,
	);
	const oneBackspace = {
		chips: (await s.chips()).length,
		armed: await s.armed(),
		announced,
		draft: shape(await s.draft()),
	};
	seen.oneBackspace = oneBackspace;
	await s.note("one Backspace", oneBackspace, "selected");
	await s.backspace();
	await s.waitFor(
		"the second Backspace to remove the chip and say so",
		async () => ({ chips: (await s.chips()).length, said: (await s.announcements()).length }),
		(seenNow) => seenNow.chips === 0 && seenNow.said > 1,
	);
	const twoBackspaces = {
		chips: 0,
		armed: await s.armed(),
		announced: await s.announcements(),
		draft: shape(await s.draft()),
	};
	seen.twoBackspaces = twoBackspaces;
	await s.note("two Backspaces", twoBackspaces);

	// Undo right after a paste gives the text back as words.
	assert.ok((await s.paste(original)) !== null, "the second paste became a chip");
	await s.undo();
	const undone = await s.waitFor("undo to take the paste back", () => s.draft(), words(1));
	const undoAfterPaste = { chips: (await s.chips()).length, draft: shape(undone) };
	seen.undoAfterPaste = undoAfterPaste;
	await s.note("undo after a paste", undoAfterPaste);
	return seen;
});

comparison("unchanged-send", async (s) => {
	const original = lines(300);
	assert.ok((await s.paste(original)) !== null, "the paste became a chip");
	await s.note("pasted", { chip: (await s.chips())[0] }, "chip");
	await s.send();
	const shown = await s.userMessages();
	const stored = await s.storedMessages();
	await s.note("sent", { shown: shown.map((text) => text.length), stored: stored.map((text) => text.length) }, "sent");
	assert.deepEqual(shown, [original], "a chip that was not pressed is sent as its text");
	assert.deepEqual(stored, [original], "and the session's store holds that text");
	return {
		shown: shown.map((text) => text.length),
		stored: stored.map((text) => text.length),
		draft: shape(await s.draft()),
	};
});

comparison(
	"unchanged-quote",
	async (s) => {
		// A phone's field takes no focus by itself: it is focused first, as a tap on it does.
		await s.caretToEnd();
		await s.type("hello");
		await s.send();
		const answer = await s.answer();
		await s.quoteAnswer();
		const [chip] = await s.chips();
		await s.note("quoted", { chip, answer: answer.length }, "quote");
		assert.equal(chip?.kind, "quote", "quoting a long answer makes a quote chip");
		await s.press(chip!.id);
		const pressed = { chips: (await s.chips()).length, armed: await s.armed(), draft: shape(await s.draft()) };
		await s.note("pressed the quote", pressed, "selected");
		assert.equal(pressed.chips, 1, "a quote chip is not unfolded");
		assert.equal(pressed.armed, true, "a press selects it, as the composer does");
		await s.backspace();
		const removed = await s.waitFor(
			"Backspace to remove the selected quote",
			() => s.chips(),
			(chips) => chips.length === 0,
		);
		return {
			chip: { kind: chip?.kind, label: chip?.label },
			pressed,
			removed: { chips: removed.length, draft: shape(await s.draft()) },
		};
	},
	BOTH,
	{ answers: [lines(12, "answer")] },
);

comparison("unchanged-mention", async (s) => {
	await s.mention();
	const [chip] = await s.chips();
	await s.note("mentioned", { chip }, "mention");
	assert.equal(chip?.kind, "mention", "the picker's choice became a mention chip");
	// The picker puts a space after the chip: the first Backspace takes the space, the second turns the chip back.
	await s.backspace();
	const spaced = await s.waitFor(
		"the first Backspace to take the space after the chip",
		() => s.draft(),
		(draft) => draft.length === 1 && typeof draft[0] !== "string",
	);
	await s.backspace();
	const after = await s.waitFor(
		"the second Backspace to turn the mention back into words",
		() => s.chips(),
		(chips) => chips.length === 0,
	);
	return {
		chip: { kind: chip?.kind, label: chip?.label },
		spaced: shape(spaced),
		after: { chips: after.length, draft: shape(await s.draft()), field: await s.fieldText() },
	};
});

comparison(
	"unchanged-drag",
	async (s) => {
		const original = lines(12, "drag");
		const id = await s.paste(original);
		assert.ok(id !== null, "the paste became a chip");
		await s.caretToEnd();
		await s.type(" tail-text");
		const before = await s.draft();
		await s.note("before the drag", { draft: shape(before) }, "before");
		await s.dragChipAfter(id, "tail-text");
		const after = await s.waitFor(
			"the chip to land after the words",
			() => s.draft(),
			(draft) => draft.length === 2 && typeof draft[0] === "string",
		);
		await s.note("dragged", { draft: shape(after) }, "after");
		assert.equal(chipAt(after, 1).id, id, "the chip keeps its id");
		return { before: shape(before), after: shape(after) };
	},
	DESKTOP,
);

comparison("unchanged-upload", async (s) => {
	await s.attach("note.txt", "hello upload");
	const chips = await s.waitFor(
		"the file to become a chip",
		() => s.chips(),
		(each) => each.length > 0,
	);
	await s.note("attached", { chips }, "attached");
	await s.send();
	const shown = await s.userMessages();
	const stored = await s.storedMessages();
	await s.note("sent", { shown: shown.map((text) => text.length), stored: stored.map((text) => text.length) }, "sent");
	return {
		chips: chips.map((chip) => ({ kind: chip.kind, label: chip.label })),
		shown: shown.map((text) => text.length),
		stored: stored.map((text) => text.length),
		draft: shape(await s.draft()),
	};
});

// A finger's press on a chip in the focused field: the browser starts no selection of its own, as without the plugin.
// Without the plugin the press selects the chip; with it the chip unfolds.
comparison(
	"unchanged-touch",
	async (s) => {
		const id = await s.paste(lines(12, "touch"));
		assert.ok(id !== null, "the paste became a chip");
		await s.caretToEnd();
		await s.press(id);
		await s.waitFor(
			"the press to take effect",
			async () => ({ chips: (await s.chips()).length, armed: await s.armed() }),
			(seen) => seen.chips === 0 || seen.armed,
		);
		const seen = {
			chips: (await s.chips()).length,
			armed: await s.armed(),
			selectionStarts: await s.selectionStarts(),
		};
		await s.note("pressed", seen, "pressed");
		assert.equal(seen.chips, s.plugin ? 0 : 1, "the chip unfolded with the plugin, and stayed without it");
		assert.equal(seen.armed, !s.plugin, "the chip was selected without the plugin, and not with it");
		return { selectionStarts: seen.selectionStarts };
	},
	PHONE,
);

comparison(
	"unchanged-layout",
	async (s) => {
		const layout = await s.layout();
		await s.note("controls", { layout }, "controls");
		return { layout };
	},
	BOTH,
);
