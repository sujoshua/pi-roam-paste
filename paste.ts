// Finds paste chips in a composer value and records where each one sits.
// A string adds its length to the offset, and a chip adds one.
// This module only works on plain data and uses no DOM or React.

/** A chip inside a composer value. */
export type Chip = { readonly id: string; readonly label: string; readonly kind: string };

/** A composer value, made of words and chips in order (Elanor's `ComposerValue`). */
export type Value = readonly (string | Chip)[];

/** A pasted text chip. Its text is sent as-is, and its label shows the line count. */
export type PasteChip = Chip & { readonly kind: "paste"; readonly text: string };

/** Returns true when `segment` is a paste chip. */
export function isPaste(segment: string | Chip): segment is PasteChip {
	return typeof segment !== "string" && segment.kind === "paste";
}

/** Returns the paste chips in `value` in order, each with its offset in the value. */
export function pastesOf(value: Value): readonly PasteAt[] {
	const pastes: PasteAt[] = [];
	let at = 0;
	for (const segment of value) {
		if (typeof segment === "string") {
			at += segment.length;
			continue;
		}
		if (isPaste(segment)) pastes.push({ chip: segment, at });
		at += 1;
	}
	return pastes;
}

/** A paste chip and the offset where it starts in the value. */
export type PasteAt = { readonly chip: PasteChip; readonly at: number };
