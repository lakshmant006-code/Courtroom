// Reef's house style for anything users read, including what the AI writes: American English,
// short and plain, no em or en dashes, and no hyphenated words (commas or simpler words instead).

/** Added to every AI system prompt. */
export const WRITING_STYLE =
  " Write in American English. Keep it short and plain. Never use em dashes or en dashes, and avoid hyphenated words: use commas, periods or simpler words instead.";

/** A safety net for AI text: long dashes become commas, and number ranges become "2 to 3". */
export function tidyDashes(text: string): string {
  return text
    .replace(/(\d)\s*[\u2013\u2014]\s*(\d)/g, "$1 to $2")
    .replace(/^[ \t]*[\u2013\u2014][ \t]*/gm, "")
    .replace(/[ \t]*[\u2013\u2014][ \t]*$/gm, "")
    .replace(/[ \t]*[\u2013\u2014][ \t]*/g, ", ")
    .replace(/,\s*([,.;:!?])/g, "$1");
}
