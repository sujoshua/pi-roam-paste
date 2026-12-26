// The maker of the plugin's names. Every name it declares starts with `joshua.paste-editor` (`<name>.<short>`).
// This module imports nothing else from the plugin, so other files can import it without cycles.

import { plugin } from "@earendil-works/pi-roam/v1";

export const pasteEditorPlugin = plugin("joshua.paste-editor");
