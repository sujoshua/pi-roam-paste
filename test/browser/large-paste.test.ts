// A large pasted block, 4,000 lines: it unfolds, takes a keystroke, and one undo takes each back. The timings are
// evidence (each from its step to what the step changed); the ceiling is far above them and catches a step that grows
// with the square of the text, not a slow machine.
import assert from "node:assert/strict";
import { chipAt, journey, lines, type Segment, shape } from "./harness.ts";

const LONG = "2026-12-25T00:00:00Z INFO request handled path=/api/v1/sessions/items/0001 status=200 duration=12ms";
const CEILING_MS = 5_000;

/** Whether the draft holds `count` segments of words and no chip. */
const words = (count: number) => (draft: readonly Segment[]) =>
	draft.length === count && draft.every((each) => typeof each === "string");

journey("large-unfold", async (s) => {
	const original = lines(4000, LONG);
	const timings: Record<string, number> = {};
	const timed = async (step: string, act: () => Promise<void>) => {
		const at = Date.now();
		await act();
		timings[step] = Date.now() - at;
	};

	await timed("paste", async () => {
		assert.ok((await s.paste(original)) !== null, "the paste became a chip");
	});
	await s.note("pasted", { characters: original.length, chip: (await s.chips())[0], timings }, "chip");
	await timed("press", async () => {
		await s.press((await s.chips())[0]!.id);
		await s.waitFor("the chip to unfold", () => s.draft(), words(1));
	});
	await s.note("pressed", { draft: shape(await s.draft()), timings }, "unfolded");
	await timed("type", async () => {
		await s.type("x");
		await s.waitFor(
			"the typed letter to land",
			() => s.draft(),
			(draft) => draft.length === 1 && draft[0] === `${original}x`,
		);
	});
	await timed("undo the letter", async () => {
		await s.undo();
		await s.waitFor(
			"the letter to go",
			() => s.draft(),
			(draft) => draft.length === 1 && draft[0] === original,
		);
	});
	await timed("undo the unfold", async () => {
		await s.undo();
		await s.waitFor(
			"the chip to come back",
			() => s.draft(),
			(draft) => draft.length === 1 && typeof draft[0] !== "string",
		);
	});
	await s.note("undone", { draft: shape(await s.draft()), timings });
	assert.equal(chipAt(await s.draft(), 0).text, original, "the chip is back with its text");
	for (const [step, ms] of Object.entries(timings)) assert.ok(ms < CEILING_MS, `${step} took ${ms} ms`);
});
