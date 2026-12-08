export const TEXT_TAGS = ['h1', 'h2', 'h3', 'p', 'a', 'div'] as const;
export type TextTag = typeof TEXT_TAGS[number];
export const FONT_FAMILIES = ['sans-serif', 'serif', 'monospace', 'Inter', 'Roboto', 'Open Sans', 'Montserrat', 'Poppins', 'Lato'] as const;
export type FontFamily = typeof FONT_FAMILIES[number];
export const FONT_WEIGHTS = [400, 500, 600, 700] as const;
export type FontWeight = typeof FONT_WEIGHTS[number];
export type Element = {
  id: string; type: string; x: number; y: number; width: number; height: number;
  font_family?: FontFamily; font_weight?: FontWeight; line_height?: number; text_align?: 'left' | 'center' | 'right'; wrap?: boolean; src?: string; text?: string; color?: string; background?: string; border?: string;
  parent_id?: string | null; radius?: number; border_width?: number; font_size?: number; geometry?: string;
  /** Text shown inside an empty input. */
  placeholder?: string;
  /** Text only: markup in the export. Unset means ScreenWeave chooses (headings, paragraphs, menu links). */
  tag?: TextTag | null;
  /** Dark scheme colours chosen by the user. Unset means ScreenWeave works them out from the light colours. */
  dark_background?: string | null; dark_border?: string | null; dark_color?: string | null;
  /** How sure the detector was about this element, 0-1. Below 0.7 it is queued for review. */
  confidence?: number;
};
export type Layout = { responsive?: boolean; version: number; background: string;
  /** Exports add a dark colour scheme that follows the visitor's system setting. */
  dark_mode?: boolean; dark_background?: string | null; viewport: { width: number; height: number }; elements: Element[]; limitations: string[] };
/** Dark colours worked out by the server (user overrides included). */
export type DarkColours = { page: string; already_dark: boolean; elements: Record<string, {background?: string; border?: string; color?: string}> };
