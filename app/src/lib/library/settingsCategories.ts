import {
  IconAppWindow,
  IconDeviceFloppy,
  IconFileText,
  IconInfoCircle,
  IconPencil,
  IconPointer,
  IconPresentation,
  IconPuzzle,
} from "@tabler/icons-svelte";

/**
 * The settings categories, in the order they appear on `/settings` and in its
 * sidebar. Each `id` is the section anchor (`#pen`, `#about`, …); QuickOpen
 * offers one command per category.
 */
export const SETTINGS_CATEGORIES = [
  { id: "pen", label: "Pen and touch", icon: IconPencil },
  { id: "editing", label: "Editing", icon: IconPointer },
  { id: "pages", label: "Pages", icon: IconFileText },
  { id: "saving", label: "Saving", icon: IconDeviceFloppy },
  { id: "window", label: "Window", icon: IconAppWindow },
  { id: "presenting", label: "Presenting", icon: IconPresentation },
  { id: "plugins", label: "Plugins", icon: IconPuzzle },
  { id: "about", label: "About", icon: IconInfoCircle },
] as const;

export type SettingsCategoryId = (typeof SETTINGS_CATEGORIES)[number]["id"];

/** Dispatched on `window` when QuickOpen jumps to a section that is already in `location.hash`. */
export const SETTINGS_JUMP_EVENT = "settings:jump";
