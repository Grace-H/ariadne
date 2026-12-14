import {
  PROPERTY_TYPE_NAMES,
  type Property,
  type PropertySnapshot,
  type RowValue,
  type PropertyType,
  rollupSetUp,
  type RollupInput,
} from '@ariadne/contracts';
import type { AriadneBridge } from '../../ipc.ts';
import type { ShowNotice } from '../notice.ts';
import type { NumberOptions } from './add-property.ts';

/*
 * The changes a property's menu makes (#934), each said in the notice bar
 * with an Undo: renaming back, putting a retyped or deleted property back
 * with every value it had, or deleting a copy again.
 */

export interface PropertyActionsOptions {
  api: Pick<AriadneBridge, 'call'>;
  notify: ShowNotice;
  showError(error: unknown): void;
  /** Shows property `id` and gives its value the keyboard, once it is there. */
  reveal(id: string): void;
}

export interface PropertyActions {
  previewRetype(property: Property, type: PropertyType): Promise<number>;
  rename(property: Property, name: string): Promise<void>;
  retype(property: Property, type: PropertyType): Promise<void>;
  setFormat(property: Property, options: NumberOptions): Promise<void>;
  /**
   * Sets what a rollup reads and does, with Undo back to `was`, what the
   * menu last stored (the property's set-up as it opened, at first).
   */
  setRollup(
    property: Property,
    input: RollupInput,
    was: RollupInput | undefined,
  ): Promise<void>;
  /** Sets a formula's words, with Undo back to `was` (#913). */
  setFormula(
    property: Property,
    expression: string,
    was: string,
  ): Promise<void>;
  duplicate(property: Property): void;
  remove(property: Property): void;
}

/** "Kind is a Select now; 2 values were left out." */
function retypedText(name: string, type: PropertyType, lost: number): string {
  const words = PROPERTY_TYPE_NAMES[type];
  // "an ID", "an Email", but "a URL".
  const article = /^(ID|[AEIO])/.test(words) ? 'an' : 'a';
  const now = `${name} is ${article} ${words} now`;
  if (lost === 0) return `${now}.`;
  return lost === 1
    ? `${now}; 1 value was left out.`
    : `${now}; ${lost.toLocaleString()} values were left out.`;
}

/** "Kind is back. 2 rows changed since, so they keep their new values." */
function skippedText(name: string, skipped: number): string {
  return skipped === 1
    ? `${name} is back. 1 row changed since, so it keeps its new value.`
    : `${name} is back. ${skipped.toLocaleString()} rows changed since, so they keep their new values.`;
}

/** What puts a deleted or retyped property back, and says what it kept. */
function undoers({ api, notify, showError, reveal }: PropertyActionsOptions) {
  const restore = (snapshot: PropertySnapshot) =>
    api
      .call('databases.restoreProperty', { snapshot })
      .then((back) => reveal(back.id))
      .catch(showError);

  const undoRetype = (snapshot: PropertySnapshot, left: RowValue[]) =>
    api
      .call('databases.undoRetype', { snapshot, left })
      .then(({ property: back, skipped }) => {
        reveal(back.id);
        if (skipped > 0) notify(skippedText(back.name, skipped));
      })
      .catch(showError);
  return { restore, undoRetype };
}

export function createPropertyActions({
  api,
  notify,
  showError,
  reveal,
}: PropertyActionsOptions): PropertyActions {
  const { restore, undoRetype } = undoers({ api, notify, showError, reveal });

  return {
    async previewRetype(property, type) {
      const { lost } = await api.call('databases.previewRetype', {
        propertyId: property.id,
        type,
      });
      return lost;
    },
    async rename(property, name) {
      await api.call('databases.changeProperty', {
        propertyId: property.id,
        name,
      });
      notify(`Renamed ${property.name} to ${name}.`, {
        label: 'Undo',
        name: `Undo renaming ${property.name}`,
        run: () =>
          void api
            .call('databases.changeProperty', {
              propertyId: property.id,
              name: property.name,
            })
            .catch(showError),
      });
    },
    async retype(property, type) {
      const { before, lost, left } = await api.call(
        'databases.changeProperty',
        {
          propertyId: property.id,
          type,
        },
      );
      if (!before) return;
      notify(retypedText(property.name, type, lost), {
        label: 'Undo',
        name: `Undo changing the type of ${property.name}`,
        run: () => void undoRetype(before, left),
      });
    },
    async setFormat(property, options) {
      await api.call('databases.changeProperty', {
        propertyId: property.id,
        options,
      });
    },
    async setRollup(property, input, was) {
      await api.call('databases.changeProperty', {
        propertyId: property.id,
        rollup: input,
      });
      if (!was) return;
      const back = rollupSetUp(was);
      notify(`${property.name} rolls up something else now.`, {
        label: 'Undo',
        name: `Undo changing what ${property.name} rolls up`,
        run: () =>
          void api
            .call('databases.changeProperty', {
              propertyId: property.id,
              rollup: back,
            })
            .catch(showError),
      });
    },
    async setFormula(property, expression, was) {
      await api.call('databases.changeProperty', {
        propertyId: property.id,
        formula: expression,
      });
      notify(`Changed the formula of ${property.name}.`, {
        label: 'Undo',
        name: `Undo changing the formula of ${property.name}`,
        run: () =>
          void api
            .call('databases.changeProperty', {
              propertyId: property.id,
              formula: was,
            })
            .catch(showError),
      });
    },
    duplicate(property) {
      api
        .call('databases.duplicateProperty', { propertyId: property.id })
        .then((copy) => {
          reveal(copy.id);
          notify(`Duplicated ${property.name} as ${copy.name}.`, {
            label: 'Undo',
            name: `Undo duplicating ${property.name}`,
            run: () =>
              void api
                .call('databases.deleteProperty', { propertyId: copy.id })
                .catch(showError),
          });
        })
        .catch(showError);
    },
    remove(property) {
      api
        .call('databases.deleteProperty', { propertyId: property.id })
        .then((snapshot) => {
          notify(`Deleted ${property.name} from every row.`, {
            label: 'Undo',
            name: `Undo deleting ${property.name}`,
            run: () => void restore(snapshot),
          });
        })
        .catch(showError);
    },
  };
}
