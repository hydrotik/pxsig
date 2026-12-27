/** The pxsig version and assistant marker on a log line (approvals/core.mjs re-exports `stamp`). */
import { agentName } from '../agents.mjs';
import { PXSIG_VERSION } from '../workspace/versions.mjs';

/**
 * A log line with the pxsig version that wrote it, never a `by` (no log names a person: the commit
 * and the pull request that add a line say who), and `agent` when this process carries an
 * assistant's marker (lib/agents.mjs; docs/agents.md#what-a-marker-changes): the assistant's name,
 * never a person's. A decision a
 * person made through the dashboard link or the CLI carries none: the CLI refuses under a marker,
 * so a server started under an assistant would otherwise mark a person's decisions with the
 * assistant that started it.
 * @type {ReadonlySet<string | undefined>}
 */
export const PERSON_VIA = new Set(['dashboard', 'cli']);
/**
 * @template {{ via?: string, by?: unknown }} L
 * @param {L} line
 * @param {NodeJS.ProcessEnv} [env]
 * @param {{ person?: boolean }} [options]
 */
export const stamp = (line, env = process.env, { person = PERSON_VIA.has(line.via) } = {}) => {
  const { by: _by, ...rest } = line;
  const agent = person ? null : agentName(env);
  return { ...rest, ...(agent ? { agent } : {}), pxsig: PXSIG_VERSION };
};
