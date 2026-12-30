/**
 * lib/bidi.mjs — the bidirectional controls text from outside pxsig must not keep: the marks
 * (U+200E, U+200F), the embeddings and overrides (U+202A-U+202E) and the isolates
 * (U+2066-U+2069). They reorder what a reader sees around them, so a line can show other text than
 * it holds. Used by lib/decisions.mjs (a decision's reason) and lib/runtime.mjs (a page's messages).
 */

/** The characters, as a regular expression character class body. */
export const BIDI_CLASS = String.raw`\u200e\u200f\u202a-\u202e\u2066-\u2069`;
