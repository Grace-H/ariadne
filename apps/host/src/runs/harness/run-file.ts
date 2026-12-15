import type { RunFile } from '@ariadne/contracts';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import type { NewFile } from '../records/records.ts';

/**
 * A file an agent changed, relative to the run's folder if inside it, with
 * `/` between folders as Git writes it on every system. Undefined when
 * `path` is no usable path.
 */
export function runFile(
  folder: string,
  path: unknown,
  change: RunFile['change'],
): NewFile | undefined {
  if (typeof path !== 'string' || !path || path.includes('\0'))
    return undefined;
  const absolute = resolve(folder, path);
  const inside = relative(folder, absolute);
  return {
    path:
      inside && !inside.startsWith('..') && !isAbsolute(inside)
        ? inside.split(sep).join('/')
        : absolute,
    change,
  };
}
