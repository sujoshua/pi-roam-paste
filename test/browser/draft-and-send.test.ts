// Checks what happens to unfolded words after a reload and after sending, in the conversation and in the session's store.
import assert from "node:assert/strict";
import { chipAt, journey, lines, type Segment, shape } from "./harness.ts";

/** Checks that the draft has `count` word segments and no chip. */
const words = (count: number) => (draft: readonly Segment[]) =>
	draft.length === count && draft.every((each) => typeof each === "string");

journey("draft-reload", async (s) => {
	const original = lines(300);
	const id = await s.paste(original);
	assert.ok(id !== null, "the paste became a chip");
	await s.press(id);
	await s.waitFor("the chip to unfold", () => s.draft(), words(1));
	await s.reload();
	const seen = {
		draft: shape(await s.draft()),
		chips: (await s.chips()).length,
		fieldHead: (await s.fieldText()).slice(0, 40),
	};
	await s.note("reloaded", seen, "reloaded");
	assert.deepEqual(await s.draft(), [original], "the draft still holds the words");
	assert.equal(seen.chips, 0, "no chip came back");
	assert.ok(seen.fieldHead.startsWith("line 1\nline 2"), "the field shows them");
});

journey("send-unfolded", async (s) => {
	const original = lines(300);
	const id = await s.paste(original);
	assert.ok(id !== null, "the paste became a chip");
	await s.press(id);
	await s.waitFor("the chip to unfold", () => s.draft(), words(1));
	await s.type(" tail");
	const typed = await s.waitFor("the typed words to land", () => s.draft(), words(1));
	assert.deepEqual(typed, [`${original} tail`], "typing goes on at the caret");
	await s.note("typed", { draft: shape(typed) });

	await s.send();
	const shown = await s.userMessages();
	const stored = await s.storedMessages();
	const seen = {
		shown: shown.map((text) => text.length),
		stored: stored.map((text) => text.length),
		draft: shape(await s.draft()),
		chips: (await s.chips()).length,
	};
	await s.note("sent", seen, "sent");
	assert.deepEqual(shown, [`${original} tail`], "the conversation shows the words as typed");
	assert.deepEqual(stored, [`${original} tail`], "the session's store holds them");
	assert.deepEqual(seen.draft, [], "the draft is cleared");
	assert.equal(seen.chips, 0, "the field is empty");

	const answer = await s.answer();
	await s.note("answered", { answer });
	assert.equal(answer, "ok", "the agent answered");
});

journey("send-mixed", async (s) => {
	const first = lines(11, "first");
	const second = lines(11, "second");
	const firstId = await s.paste(first);
	const secondId = await s.paste(second);
	assert.ok(firstId !== null && secondId !== null, "both pastes became chips");

	await s.reload();
	const restored = await s.waitFor(
		"both chips to return after reload",
		() => s.draft(),
		(draft) => draft.length === 2 && draft.every((each) => typeof each !== "string"),
	);
	await s.note("reloaded", { draft: shape(restored), chips: await s.chips() }, "reloaded");
	assert.equal(chipAt(restored, 0).id, firstId, "the first chip keeps its id");
	assert.equal(chipAt(restored, 1).id, secondId, "the second chip keeps its id");
	assert.equal(chipAt(restored, 0).text, first);
	assert.equal(chipAt(restored, 1).text, second);

	await s.press(firstId);
	const unfolded = await s.waitFor(
		"the first chip to unfold",
		() => s.draft(),
		(draft) => draft.length === 2 && typeof draft[0] === "string",
	);
	assert.deepEqual(unfolded[0], first, "only the first text unfolds");
	assert.equal(chipAt(unfolded, 1).id, secondId, "the second chip keeps its id");
	assert.equal(chipAt(unfolded, 1).text, second, "the second chip is untouched");

	await s.type("x");
	const edited = await s.waitFor(
		"x to land in the first text",
		() => s.draft(),
		(draft) => draft[0] === `${first}x`,
	);
	await s.note("edited", { draft: shape(edited) });
	assert.equal(chipAt(edited, 1).id, secondId);
	assert.equal(chipAt(edited, 1).text, second);

	const expected = `${first}x${second}`;
	await s.send();
	const shown = await s.userMessages();
	const stored = await s.storedMessages();
	const after = await s.waitFor(
		"the draft and chips to clear",
		async () => ({ draft: await s.draft(), chips: (await s.chips()).length }),
		(seen) => seen.draft.length === 0 && seen.chips === 0,
	);
	await s.note(
		"sent",
		{
			shown: shown.map((text) => text.length),
			stored: stored.map((text) => text.length),
			draft: shape(after.draft),
			chips: after.chips,
		},
		"sent",
	);
	assert.deepEqual(shown, [expected], "the conversation shows the edited text and the untouched chip together");
	assert.deepEqual(stored, [expected], "the session's store holds the same message");
	assert.deepEqual(after.draft, [], "the draft is cleared");
	assert.equal(after.chips, 0, "the field is empty");
});
