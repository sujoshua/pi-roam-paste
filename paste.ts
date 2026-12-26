// The domain of a pasted block in the composer: the chips a value holds and where each sits (a chip counts as one
// offset). Pure: no DOM, no React.

/** A chip as the composer holds it: its editor id and its label. */
export type Chip = { readonly id: string; readonly label: string; readonly kind: string };

/** A composer value: words and chips in order (Elanor's `ComposerValue`). */
export type Value = readonly (string | Chip)[];

/** A long pasted text, sent verbatim; its label gives its line count. */
export type PasteChip = Chip & { readonly kind: "paste"; readonly text: string };

/** Whether `segment` is a paste chip. */
export function isPaste(segment: string | Chip): segment is PasteChip {
	return typeof segment !== "string" && segment.kind === "paste";
}

/** The paste chips of `value` in order, each with the offset it sits at: a string counts its length, a chip one. */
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

/** A paste chip in a value, and the offset it sits at. */
export type PasteAt = { readonly chip: PasteChip; readonly at: number };
