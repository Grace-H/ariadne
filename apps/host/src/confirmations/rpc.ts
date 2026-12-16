import type { HostContext, HostFeature } from '../host-feature.ts';
import { Confirmations } from './confirmations.ts';

type ConfirmMethod = 'confirmations.list' | 'confirmations.answer';

/**
 * Questions to the user before an agent or the assistant removes something
 * for good (#1614). Every window hears when one comes or goes.
 */
export function confirmationsFeature({
  clients,
}: Pick<HostContext, 'clients'>): HostFeature<ConfirmMethod> & {
  confirmations: Confirmations;
} {
  const confirmations = new Confirmations();
  confirmations.onChange(() =>
    clients.broadcast({
      type: 'event',
      event: 'confirmations.changed',
      data: { confirmations: confirmations.list() },
    }),
  );
  return {
    confirmations,
    agentTools: { ask: confirmations.ask },
    handlers: {
      'confirmations.list': () => ({ confirmations: confirmations.list() }),
      'confirmations.answer': ({ id, allow }) => ({
        answered: confirmations.answer(id, allow),
      }),
    },
    close: () => {
      confirmations.close();
      return Promise.resolve();
    },
  };
}
