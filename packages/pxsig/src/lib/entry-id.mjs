/**
 * entry-id.mjs — the entry id's shape (docs/spec.md#entry-id) in one place:
 * `<story>[__<state>][@<mode>]`. Every check that an id is safe to join into a path or accept from
 * a request, and every strip of an id back to its story, comes from here.
 */

/** A Storybook story id: `<section>--<name>`. */
export const STORY_ID = /^[a-z0-9-]+--[a-z0-9-]+$/;

/**
 * An entry id. A request's id that fails it is refused. A manifest's id is held to `isFileNameId`
 * when the manifest is read (lib/manifest-read.mjs). A state or mode name not of this form is
 * refused when stories are expanded (lib/names.mjs `refuseInvalidNames`), and one with `/`, `\`, a
 * control character or a lone surrogate is refused when the manifest is read.
 */
export const ENTRY_ID = /^[a-z0-9-]+--[a-z0-9-]+(__[a-z0-9-]+)?(@[a-z0-9-]+)?$/;

/**
 * Whether a value is an entry id.
 * @param {unknown} id
 * @returns {id is string}
 */
export const isEntryId = (id) => typeof id === 'string' && ENTRY_ID.test(id);

/**
 * Whether a value is one file name, safe to join into a path as `<id>.png`: not empty, not `.` or
 * `..`, and with no `/`, `\` or control character (`\p{Cc}`: U+0000-001F and U+007F-009F, Rust's
 * `char::is_control`) and no lone surrogate (`\p{Cs}`: a surrogate left unpaired, which makes the
 * string not well-formed Unicode: `encodeURIComponent` refuses it and a Rust `String` cannot hold
 * it). Every entry id is one.
 * @param {unknown} id
 * @returns {id is string}
 */
export const isFileNameId = (id) =>
  typeof id === 'string' &&
  id !== '' &&
  id !== '.' &&
  id !== '..' &&
  !/[/\\\p{Cc}\p{Cs}]/u.test(id);

/**
 * Whether a value is a Storybook story id.
 * @param {unknown} id
 * @returns {id is string}
 */
export const isStoryId = (id) => typeof id === 'string' && STORY_ID.test(id);

/**
 * The story id an entry id belongs to: `<story>[__<state>][@<mode>]` → `<story>`.
 * @param {unknown} id
 */
export const storyOf = (id) => String(id).replace(/(__[^@]+)?(@.+)?$/, '');

/**
 * An entry id without its mode: `<story>[__<state>][@<mode>]` → `<story>[__<state>]`.
 * @param {string} id
 */
export const withoutMode = (id) => id.replace(/@[a-z0-9-]+$/, '');

/**
 * A width suite entry's id and group: `<story>[__<state>]@<mode>-<width>`, the mode always named
 * (the default mode too), and the group, the id without `-<width>`. An id of this form is an
 * entry id: the width rides in the mode segment.
 * @param {string} story
 * @param {string | null | undefined} state
 * @param {string} mode
 * @param {number} width
 * @returns {{ id: string, group: string }}
 */
export function widthEntryId(story, state, mode, width) {
  const group = `${story}${state ? `__${state}` : ''}@${mode}`;
  return { id: `${group}-${width}`, group };
}
