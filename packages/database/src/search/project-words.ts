/**
 * Projects named by `#` in typed words: shared by task words ("#Cave")
 * and search ("#Cave" keeps a search to the project).
 */

/** A project `#` can name. */
export interface NamedProject {
  id: string;
  name: string;
}

/**
 * The project named by `#` and the words from `keys[i]` on (lower case,
 * without a trailing `,` or `.`), the longest name that fits when names
 * share words, and how many words it took.
 */
export function projectAt<P extends NamedProject>(
  keys: readonly string[],
  i: number,
  projects: readonly P[],
): { count: number; project: P } | undefined {
  const first = keys[i];
  if (!first?.startsWith('#') || first.length < 2) return undefined;
  let best: { count: number; project: P } | undefined;
  for (const project of projects) {
    const name = projectWords(project.name);
    const count = name.length;
    if (count === 0 || count <= (best?.count ?? 0)) continue;
    const typed = keys.slice(i, i + count);
    typed[0] = typed[0]!.slice(1);
    if (typed.length === count && typed.every((w, n) => w === name[n])) {
      best = { count, project };
    }
  }
  return best;
}

/** A project's name as the keys `projectAt` compares typed words with. */
export const projectWords = (name: string): string[] =>
  name
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.replace(/[,.]$/, ''));
