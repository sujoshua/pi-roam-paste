// The page facet: unfolding a pasted block in the composer's own field. A press on a paste chip replaces the chip
// with its text as the field's own words. The block is then edited in place, with the composer's own undo. The
// plugin keeps no state and draws nothing: an unfold is one edit of the composer's value, and nothing folds back.

import { Composer } from "@earendil-works/elanor-react";
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useRef } from "react";
import { type Chip, pastesOf } from "./paste.ts";
import { pasteEditorPlugin } from "./plugin.ts";

/** The part's name in the composer's parts. */
const PART = pasteEditorPlugin.id("unfold");

export default defineFacet((_host, self) => {
	composerPart(self, { slot: "controls", part: PART, component: UnfoldPart });
});

/** The composer part: it draws nothing; a press on one of its composer's paste chips unfolds the block. */
function UnfoldPart() {
	const actions = Composer.useActions<Chip>();
	const root = useRef<HTMLSpanElement>(null);

	/** Replaces the chip `id` with its text, in place (one undo step), and leaves the caret after it. */
	const unfold = useCallback(
		(id: string) => {
			const entry = pastesOf(actions.getValue()).find((entry) => entry.chip.id === id);
			if (entry === undefined) return;
			if (actions.insert(entry.chip.text, { at: { start: entry.at, end: entry.at + 1 } })) {
				actions.focus({ at: "caret" });
			}
		},
		[actions],
	);

	// A press on a paste chip unfolds it. The press is kept from the editor, which would select the chip for removal
	// and say so. A finger's press is kept from it too, as it selects the chip before the click; a mouse or a pen
	// keeps its press, so a chip can still be dragged. The editor would also keep a finger's press from the browser
	// while the field has the focus, so the browser does not start its own selection of the chip; since the plugin
	// takes the press first, it keeps it from the browser itself in that case.
	useEffect(() => {
		const onClick = (event: MouseEvent) => {
			const host = pasteHost(root.current, event.target);
			if (host === null) return;
			event.stopPropagation();
			unfold(host.getAttribute("data-chip-id") ?? "");
		};
		const onPointerDown = (event: PointerEvent) => {
			if (event.pointerType !== "touch" || pasteHost(root.current, event.target) === null) return;
			event.stopPropagation();
			const field = root.current?.closest("[data-composer]")?.querySelector("[data-message]") ?? null;
			if (field !== null && field === document.activeElement) event.preventDefault();
		};
		document.addEventListener("click", onClick, true);
		document.addEventListener("pointerdown", onPointerDown, true);
		return () => {
			document.removeEventListener("click", onClick, true);
			document.removeEventListener("pointerdown", onPointerDown, true);
		};
	}, [unfold]);

	// Where the part is, to tell its own composer's chips from another composer's. It shows nothing.
	return <span data-paste-unfold="" ref={root} hidden />;
}

/** The host of the paste chip under `target` in the composer around `root`, or `null`. */
function pasteHost(root: HTMLElement | null, target: EventTarget | null): HTMLElement | null {
	const host = (target instanceof Element ? target.closest<HTMLElement>("[data-chip-id]") : null) ?? null;
	if (host === null || host.querySelector('[data-chip-kind="paste"]') === null) return null;
	const composer = root?.closest("[data-composer]");
	return composer?.contains(host) === true ? host : null;
}
