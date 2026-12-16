import type { Identity, IdentitySetup } from '@ariadne/contracts';
import { statusOf } from '../connection-checks.ts';

/**
 * The GitHub login the last check found for the Copilot CLI connection
 * identity `identity` picks, like `@ada`. It is the account the connection's
 * folder names; Copilot CLI may keep the sign-in itself in the system
 * keychain, so this is a hint and not a promise.
 */
function copilotLogin(identity: Identity): string | undefined {
  return statusOf(identity.connections.copilot)?.account ?? undefined;
}

/** What shows under an identity's Copilot CLI picker, and whether it warns. */
export function copilotNote(
  identity: Identity,
  setup: IdentitySetup,
): { text: string; warn: boolean } {
  const login = copilotLogin(identity);
  if (!login) return { text: '', warn: false };
  // Another identity on a different connection that reads as the same login:
  // a keychain shared between folders could let one run act as the other.
  const same = setup.identities.filter(
    (other) =>
      other.id !== identity.id &&
      other.connections.copilot !== identity.connections.copilot &&
      copilotLogin(other) === login,
  );
  if (same.length === 0) return { text: `Signed in as ${login}`, warn: false };
  const names = same.map((other) => other.name).join(' and ');
  return {
    text: `Signed in as ${login}, the same GitHub account as ${names}. A run here could act as that account.`,
    warn: true,
  };
}
