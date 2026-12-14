/**
 * entry-id.mjs — the entry id's shape (docs/spec.md#entry-id) in one place:
 * `<story>[__<state>][@<mode>]`. Every check that an id is safe to join into a path or accept from
 * a request, and every strip of an id back to its story, comes from here.
 */

/** A Storybook story id: `<section>--<name>`. */
export const STORY_ID = /^[a-z0-9-]+--[a-z0-9-]+$/;

/** An entry id: nothing that fails it is ever joined into a path or accepted from a request. */
export const ENTRY_ID = /^[a-z0-9-]+--[a-z0-9-]+(__[a-z0-9-]+)?(@[a-z0-9-]+)?$/;

/**
 * Whether a value is an entry id.
 * @param {unknown} id
 * @returns {id is string}
 */
export const isEntryId = (id) => typeof id === 'string' && ENTRY_ID.test(id);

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
