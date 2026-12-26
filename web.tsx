// Unfolds a pasted block in the composer's own field.
// Pressing a paste chip replaces it with its text in place, as one undoable edit.
// The text stays ordinary words, and the plugin keeps no state and draws nothing.

import { Composer } from "@earendil-works/elanor-react";
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useRef } from "react";
import { type Chip, pastesOf } from "./paste.ts";
import { pasteEditorPlugin } from "./plugin.ts";

/** The name of this composer part. */
const PART = pasteEditorPlugin.id("unfold");

export default defineFacet((_host, self) => {
	composerPart(self, { slot: "controls", part: PART, component: UnfoldPart });
});

/** The composer part. It draws nothing and unfolds one of its composer's paste chips when pressed. */
function UnfoldPart() {
	const actions = Composer.useActions<Chip>();
	const root = useRef<HTMLSpanElement>(null);

	/** Replaces the chip `id` with its text in place as one undo step, then leaves the caret after the text. */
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

	// Listen on this composer in the capture phase, before the built-in editor sees the press.
	// A press on a paste chip unfolds it, and the editor must not also select the chip for removal.
	// Touch presses are intercepted before the click, because the editor selects a chip on pointerdown.
	// Mouse and pen presses pass through so chips can still be dragged.
	// The editor also blocks the browser's own touch selection while the field has focus, so do the same here.
	useEffect(() => {
		const composer = root.current?.closest<HTMLElement>("[data-composer]") ?? null;
		if (composer === null) return;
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
		composer.addEventListener("click", onClick, true);
		composer.addEventListener("pointerdown", onPointerDown, true);
		return () => {
			composer.removeEventListener("click", onClick, true);
			composer.removeEventListener("pointerdown", onPointerDown, true);
		};
	}, [unfold]);

	// This hidden span anchors the part inside its composer, so chips in another composer are ignored.
	return <span data-paste-unfold="" ref={root} hidden />;
}

/** Returns the paste chip element under `target` in the composer around `root`, or `null`. */
function pasteHost(root: HTMLElement | null, target: EventTarget | null): HTMLElement | null {
	const host = (target instanceof Element ? target.closest<HTMLElement>("[data-chip-id]") : null) ?? null;
	if (host === null || host.querySelector('[data-chip-kind="paste"]') === null) return null;
	const composer = root?.closest("[data-composer]");
	return composer?.contains(host) === true ? host : null;
}
