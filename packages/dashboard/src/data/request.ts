/** Requests to the pxsig server (data.ts): whether the page is served, and the project in view. */
export const served =
  typeof location !== 'undefined' && location.protocol.startsWith('http') && !window.PXSIG?.static;

/** The project in view: `?project=` in the URL, else the one owning `?story=` (the Storybook panel). */
export const query =
  typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
export let currentProject: string | null = query.get('project');
export const scope = () =>
  currentProject
    ? `?project=${encodeURIComponent(currentProject)}`
    : query.get('story')
      ? `?story=${encodeURIComponent(query.get('story')!)}`
      : '';
export const withProject = (body: object) =>
  JSON.stringify(currentProject ? { project: currentProject, ...body } : body);

/** The server's JSON answer (server.md): its fields, and on a refusal `error` and `code`. */
export type Answer = Record<string, unknown> & { error?: string; code?: string };

/**
 * A request to the server: a GET, or with `body` a JSON POST. Resolves with the answer whether
 * the server took the request or refused it; a body that is not JSON reads as {}.
 */
export async function answer(
  path: string,
  body?: string
): Promise<{ ok: boolean; status: number; body: Answer }> {
  const r = await fetch(
    path,
    body === undefined
      ? { cache: 'no-store' }
      : { method: 'POST', headers: { 'content-type': 'application/json' }, body }
  );
  return {
    ok: r.ok,
    status: r.status,
    body: await (r.json() as Promise<Answer>).catch(() => ({})),
  };
}

/** Why the server refused: its `error`, else the HTTP status. */
export const refusal = (r: { status: number; body: Answer }) =>
  String(r.body.error || `HTTP ${r.status}`);

/**
 * A request whose refusal is thrown (its `error`). `valid` says whether an answer the server took
 * has what the caller reads; one without it is thrown too. Not for decisions: link.ts `decide`.
 */
export async function request<T>(
  path: string,
  body?: string,
  valid?: (a: Partial<T>) => boolean
): Promise<T> {
  const r = await answer(path, body);
  if (!r.ok || (valid && !valid(r.body as Partial<T>))) throw new Error(refusal(r));
  return r.body as T;
}

/** The project the server answered for (fetchData in data.ts). */
export const setCurrentProject = (p: string | null) => {
  currentProject = p;
};
