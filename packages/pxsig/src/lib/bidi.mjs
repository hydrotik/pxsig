/**
 * lib/bidi.mjs — Unicode's Bidi_Control characters, which text from outside pxsig must not keep:
 * the Arabic letter mark (U+061C), the left-to-right and right-to-left marks (U+200E, U+200F),
 * the embeddings, overrides and their pop (U+202A-U+202E) and the isolates and their pop
 * (U+2066-U+2069), 12 in all. They reorder what a reader sees around them, so a line can show
 * other text than it holds. Used by lib/decisions.mjs (a decision's reason) and
 * lib/runtime-message.mjs (a page's messages).
 */

/** The characters, as a regular expression character class body: `/\p{Bidi_Control}/u`'s set. */
export const BIDI_CLASS = String.raw`\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069`;
