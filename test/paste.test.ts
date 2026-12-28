// Tests for finding paste chips in a composer value and their offsets.
import assert from "node:assert/strict";
import { it } from "node:test";
import { type Chip, isPaste, pastesOf, type Value } from "../paste.ts";

const paste = (id: string, text = "pasted"): Chip & { readonly kind: "paste"; readonly text: string } => ({
	kind: "paste",
	id,
	label: "12 lines",
	text,
});
const quote: Chip = { kind: "quote", id: "quote:k", label: "quoted response" };
const mention: Chip = { kind: "mention", id: "m1", label: "Anna" };

it("tells a paste chip from words and from other chips", () => {
	assert.equal(isPaste("words"), false);
	assert.equal(isPaste(quote), false);
	assert.equal(isPaste(mention), false);
	assert.equal(isPaste(paste("p1")), true);
});

it("finds the paste chips of a value in order, each with the offset it sits at", () => {
	const value: Value = ["ab", paste("p1"), "cde", quote, paste("p2"), ""];
	assert.deepEqual(pastesOf(value), [
		{ chip: paste("p1"), at: 2 },
		{ chip: paste("p2"), at: 7 },
	]);
	assert.deepEqual(pastesOf([]), []);
	assert.deepEqual(pastesOf(["only words", mention]), []);
});

it("counts a string by its UTF-16 length and each chip as one offset", () => {
	const p1 = paste("p1");
	const p2 = paste("p2");
	const value: Value = ["😀", quote, p1, "e\u0301", p2];
	assert.deepEqual(pastesOf(value), [
		{ chip: p1, at: 3 },
		{ chip: p2, at: 6 },
	]);
});
