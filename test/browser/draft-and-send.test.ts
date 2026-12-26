// What becomes of the unfolded words: the draft a reload restores, and the message a send commits, shown in the
// conversation and held in the session's store.
import assert from "node:assert/strict";
import { journey, lines, type Segment, shape } from "./harness.ts";

/** Whether the draft holds `count` segments of words and no chip. */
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
