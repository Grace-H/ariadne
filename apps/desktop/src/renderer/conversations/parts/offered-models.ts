import type { ConnectionId, RunModel } from '@ariadne/contracts';
import { nameOf } from '../../connection-names.ts';
import type { PickerChoice } from '../../picker/choices.ts';

/** Whose models a list is: an added connection's, or the tool's own. */
export interface ModelSource {
  connection?: ConnectionId | undefined;
  /** The tool could not list them: what shows is a stand-in or nothing. */
  unverified?: boolean | undefined;
}

/** The models the tools and servers list, which the picker offers. */
export interface OfferedModels {
  local: readonly string[];
  /** Each sign-in's list, by connection id; none until it is asked. */
  tools: ReadonlyMap<ConnectionId, readonly RunModel[]>;
  /** The sign-ins whose tool could not list their models. */
  unverified: ReadonlySet<ConnectionId>;
}

/**
 * A connection's heading in the menu: its name, and when its tool could
 * not list the models, that they are not checked (a problem the connection
 * check found says so itself and replaces this).
 */
export function heading(
  connection: ConnectionId,
  offered: OfferedModels,
): Pick<PickerChoice, 'group' | 'title'> {
  if (!offered.unverified.has(connection)) return { group: nameOf(connection) };
  return {
    group: `${nameOf(connection)} · Models not checked`,
    title: `${nameOf(connection)} could not list the models this sign-in offers, so some here may not be available to it.`,
  };
}
