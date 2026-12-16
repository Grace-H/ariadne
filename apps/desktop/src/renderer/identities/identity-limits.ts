import {
  identityConnection,
  LimitPolicy,
  type Identity,
  type IdentitySetup,
  type RunHarness,
} from '@ariadne/contracts';
import type { AriadneBridge } from '../../ipc.ts';
import { choiceRow } from '../appearance/choice-row.ts';
import { nameOf } from '../connection-names.ts';
import { button, el } from '../dom.ts';
import { identitySetup } from './identity-setup.ts';

/**
 * What an identity's runs do when their plan runs out, in Settings ›
 * Identities (#1054): wait for the reset (the default), go on with the next
 * tool in the identity's order, or ask. The order lists the identity's own
 * tools, and moves by ↑ ↓, Alt and the arrow keys, or a drag.
 */

const POLICY_LABELS: Record<LimitPolicy, string> = {
  wait: 'Wait for it to reset',
  next: 'Continue on the next tool',
  ask: 'Ask me',
};

/** What each choice does, said under the buttons. */
const POLICY_HELP: Record<LimitPolicy, string> = {
  wait: 'A run that hits its plan’s limit waits and goes on by itself when the plan resets.',
  next: 'A run that hits its plan’s limit goes on with the next tool below that is signed in and has room, and says so in its timeline. If none has room it waits.',
  ask: 'A run that hits its plan’s limit waits, and its timeline offers Continue on… to go on with another tool.',
};

/** `order` with the tool at `from` moved to `to`; the same list if it can't. */
export function moveTool(
  order: readonly RunHarness[],
  from: number,
  to: number,
): RunHarness[] {
  const moved = order[from];
  if (moved === undefined || to < 0 || to >= order.length || from === to)
    return [...order];
  const rest = order.filter((_, index) => index !== from);
  rest.splice(to, 0, moved);
  return rest;
}

/** What the field needs from its section. */
export interface LimitsFieldContext {
  api: Pick<AriadneBridge, 'call'>;
  send: (call: () => Promise<IdentitySetup>) => Promise<unknown>;
}

/** Orders sent and not yet answered, on top of the host's last answer. */
const pending = new Map<string, RunHarness[]>();

/** The identity as the host last said it, or the one drawn. */
function current(identity: Identity): Identity {
  const stored =
    identitySetup()?.identities.find((one) => one.id === identity.id) ??
    identity;
  const order = pending.get(identity.id);
  return order ? { ...stored, limits: { ...stored.limits, order } } : stored;
}

/** The "When a plan runs out" field of `identity`'s row, with its order. */
export function limitsField(
  identity: Identity,
  { api, send }: LimitsFieldContext,
): HTMLElement {
  const id = `identity-${identity.id}-limits`;
  const update = (limits: { policy?: LimitPolicy; order?: RunHarness[] }) => {
    // A second move before the answer builds on the first.
    if (limits.order) pending.set(identity.id, limits.order);
    return send(() =>
      api.call('identities.update', { id: identity.id, limits }),
    ).finally(() => pending.delete(identity.id));
  };
  const policy = choiceRow<LimitPolicy>({
    id,
    label: 'When a plan runs out',
    values: LimitPolicy.options,
    labels: POLICY_LABELS,
    pick: (value) => void update({ policy: value }),
  });
  policy.mark(identity.limits.policy);
  for (const button of policy.row.querySelectorAll('button'))
    button.dataset['focusKey'] =
      `${identity.id}:limits:${button.dataset['value']}`;
  const help = el('p', {
    className: 'hint identity-limits-help',
    textContent: POLICY_HELP[identity.limits.policy],
  });
  return el(
    'div',
    { className: 'identity-limits' },
    policy.row,
    help,
    orderList(identity, update),
  );
}

/** The identity's tools, in the order `Continue on the next tool` tries. */
function orderList(
  identity: Identity,
  update: (limits: { order: RunHarness[] }) => Promise<unknown>,
): HTMLElement {
  const label = el('p', {
    id: `identity-${identity.id}-order-label`,
    className: 'identity-group',
    textContent: 'Order of tools',
  });
  const list = el('ol', { className: 'identity-order' });
  list.setAttribute('aria-labelledby', label.id);
  const order = identity.limits.order;
  let dragging: RunHarness | undefined;
  const clearMarks = () => {
    for (const item of list.querySelectorAll<HTMLElement>('[data-drop]'))
      delete item.dataset['drop'];
  };
  const move = (harness: RunHarness, by: number) => {
    const from = current(identity).limits.order.indexOf(harness);
    void update({
      order: moveTool(current(identity).limits.order, from, from + by),
    });
  };
  const items = order.map((harness, index) => {
    const tool = nameOf(identityConnection(identity, harness));
    const control = (text: string, by: number) => {
      const off = index + by < 0 || index + by >= order.length;
      const element = button(text, () => {
        if (!off) move(harness, by);
      });
      element.className = 'setting-part-action';
      element.setAttribute(
        'aria-label',
        `Move ${tool} ${by < 0 ? 'up' : 'down'} in ${identity.name}’s order`,
      );
      element.dataset['focusKey'] =
        `${identity.id}:order:${harness}:${by < 0 ? 'up' : 'down'}`;
      if (off) element.setAttribute('aria-disabled', 'true');
      return element;
    };
    const item = el(
      'li',
      { className: 'identity-tool', draggable: true },
      el('span', {
        className: 'identity-tool-rank',
        textContent: `${index + 1}`,
      }),
      el('span', { className: 'identity-tool-name', textContent: tool }),
      control('↑', -1),
      control('↓', 1),
    );
    item.dataset['tool'] = harness;
    item.addEventListener('keydown', (event) => {
      if (
        !event.altKey ||
        (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')
      )
        return;
      event.preventDefault();
      move(harness, event.key === 'ArrowUp' ? -1 : 1);
    });
    item.addEventListener('dragstart', (event) => {
      dragging = harness;
      list.dataset['dragging'] = 'true';
      if (!event.dataTransfer) return;
      event.dataTransfer.effectAllowed = 'move';
      // A type of its own, so a row dropped on a page or field types nothing.
      event.dataTransfer.setData('application/x-ariadne-tool', tool);
    });
    item.addEventListener('dragover', (event) => {
      if (dragging === undefined || dragging === harness) return;
      event.preventDefault();
      clearMarks();
      const box = item.getBoundingClientRect();
      item.dataset['drop'] =
        event.clientY > box.top + box.height / 2 ? 'after' : 'before';
    });
    item.addEventListener('drop', (event) => {
      event.preventDefault();
      const dragged = dragging;
      const after = item.dataset['drop'] === 'after';
      clearMarks();
      if (dragged === undefined || dragged === harness) return;
      const now = current(identity).limits.order;
      const from = now.indexOf(dragged);
      const target = now.indexOf(harness) + (after ? 1 : 0);
      // Taking it out first shifts the later places up by one.
      void update({
        order: moveTool(now, from, from < target ? target - 1 : target),
      });
    });
    item.addEventListener('dragend', () => {
      dragging = undefined;
      delete list.dataset['dragging'];
      clearMarks();
    });
    return item;
  });
  list.append(...items);
  return el(
    'div',
    { className: 'identity-order-field' },
    label,
    list,
    el('p', {
      className: 'hint',
      textContent:
        'Drag a tool, or use ↑ ↓ or Alt with the arrow keys. A run only moves down this list, to a tool of another company, and only with the connections this identity picked.',
    }),
  );
}
