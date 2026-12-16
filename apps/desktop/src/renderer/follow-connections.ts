import { followConnectionNames } from './connection-names.ts';
import { followConnectionOut } from './connection-out.ts';
import type { FollowHostApi } from './follow-host.ts';
import type { AriadneBridge } from '../ipc.ts';

/**
 * What every window keeps of the connections: their names and added ones,
 * and which are out of usage. Called once per window.
 */
export function followConnections(
  api: FollowHostApi & Pick<AriadneBridge, 'call'>,
  onError: (error: unknown) => void,
): void {
  followConnectionNames(api, onError);
  followConnectionOut(api, onError);
}
