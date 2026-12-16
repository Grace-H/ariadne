import type { RpcMethodName } from '@ariadne/contracts';
import type { HostContext, HostFeature } from '../host-feature.ts';
import { AiService } from '../ai/ai.ts';
import { connectionEnv } from '../ai/sign-in-folder.ts';
import { claudeAccess } from '../claude-code/claude-complete.ts';
import type { Ask } from '../confirmations/confirmations.ts';
import { projectIdentity } from '../identities/store.ts';
import { PropertyFills } from './fill.ts';
import { coversOf } from './covers.ts';

type DatabaseMethod = Extract<RpcMethodName, `databases.${string}`>;

/**
 * Databases' properties and row values (#933), changes to the properties
 * themselves (#934), rows' values in their history (#935) and views
 * (#997). Every change goes to every
 * client, the one that made it too: its windows share one connection.
 */
export function databaseFeature(
  context: HostContext,
  ask: Ask,
): HostFeature<DatabaseMethod> {
  const { db, clients, workspace } = context;
  const { rows, properties: shapes, views, templates } = workspace.databases;
  const ai = fillService(context);
  const fills = new PropertyFills({ db, workspace, ai, ask });
  workspace.databases.fills = fills;
  const stopPages = workspace.pages.onChange((change) => {
    if (change.kind === 'update') fills.changed([change.id], change.origin);
  });
  const stopTasks = workspace.tasks.onChange((change) => {
    if (change.kind === 'description')
      fills.changed([change.id], change.origin);
  });
  const stopRows = workspace.databases.onChange((change) => {
    if (change.rows) fills.changed(change.rows, change.origin);
  });
  const stop = workspace.databases.onChange(({ databaseId, rows }) =>
    clients.broadcast({
      type: 'event',
      event: 'databases.changed',
      data: { databaseId, rows },
    }),
  );
  const stopViews = workspace.databases.onViewsChange(({ databaseId, views }) =>
    clients.broadcast({
      type: 'event',
      event: 'databases.viewsChanged',
      data: { databaseId, views },
    }),
  );
  return {
    close: () => {
      stop();
      stopViews();
      stopRows();
      stopPages();
      stopTasks();
      delete workspace.databases.fills;
      return fills.close();
    },
    handlers: {
      'databases.fill': ({ propertyId, request }) =>
        fills.request(propertyId, request),
      'databases.row': ({ id }) => rows.row(id),
      'databases.table': ({ id }) => workspace.databases.table(id),
      'databases.properties': ({ id }) => workspace.databases.propertiesOf(id),
      'databases.rows': ({ databaseId, ids }) =>
        workspace.databases.rowsOf(databaseId, ids),
      'databases.covers': ({ databaseId, ids }) =>
        coversOf(db, databaseId, ids),
      'databases.people': ({ search }) => workspace.databases.people(search),
      'databases.rowVersion': ({ id, versionId }) =>
        workspace.databases.rowVersion(id, versionId),
      'databases.setValue': ({ rowId, propertyId, value }, connection) =>
        rows.setValue(rowId, propertyId, value, connection),
      'databases.setMany': (change, connection) =>
        rows.setMany(change, connection),
      'databases.undoSetMany': (undo, connection) => ({
        changed: rows.undoSetMany(undo, connection),
      }),
      'databases.duplicateRows': ({ databaseId, ids }, connection) => ({
        created: workspace.databases.duplicateRows(databaseId, ids, connection),
      }),
      'databases.trashRows': ({ databaseId, ids }, connection) => ({
        deleted: workspace.databases.trashRows(databaseId, ids, connection),
      }),
      'databases.restoreRows': ({ databaseId, ids }, connection) => ({
        restored: workspace.databases.restoreRows(databaseId, ids, connection),
      }),
      'databases.addProperty': ({ databaseId, ...property }, connection) =>
        rows.addProperty(databaseId, property, connection),
      'databases.addChoice': ({ propertyId, name }, connection) =>
        rows.addChoice(propertyId, name, connection),
      'databases.changeProperty': ({ propertyId, ...change }, connection) =>
        shapes.change(propertyId, change, connection),
      'databases.previewRetype': ({ propertyId, type }) =>
        shapes.previewRetype(propertyId, type),
      'databases.duplicateProperty': ({ propertyId }, connection) =>
        shapes.duplicate(propertyId, connection),
      'databases.moveProperty': ({ propertyId, to }, connection) =>
        shapes.move(propertyId, to, connection),
      'databases.deleteProperty': ({ propertyId }, connection) =>
        shapes.delete(propertyId, connection),
      'databases.restoreProperty': ({ snapshot }, connection) =>
        shapes.restore(snapshot, connection),
      'databases.undoRetype': ({ snapshot, left }, connection) =>
        shapes.undoRetype(snapshot, left, connection),
      'databases.templates': ({ databaseId }) => templates.list(databaseId),
      'databases.newRow': ({ databaseId, template }, connection) =>
        templates.newRow(databaseId, template, connection),
      'databases.createTemplate': ({ databaseId, from }, connection) =>
        templates.create(databaseId, from, connection),
      'databases.setDefaultTemplate': ({ databaseId, id }) =>
        templates.setDefault(databaseId, id),
      'databases.duplicate': ({ id, withRows }, connection) =>
        workspace.databases.duplicate(id, withRows, connection),
      'databases.previewCsv': ({ text }) =>
        workspace.databases.previewCsv(text),
      'databases.importCsv': (input, connection) =>
        workspace.databases.importCsv(input, connection),
      'databases.exportCsv': (input) => workspace.databases.exportCsv(input),
      'databases.views': ({ databaseId }) => views.list(databaseId),
      'databases.createView': ({ databaseId, ...view }, connection) =>
        views.create(databaseId, view, connection),
      'databases.updateView': ({ id, ...change }, connection) =>
        views.update(id, change, connection),
      'databases.duplicateView': ({ id }, connection) =>
        views.duplicate(id, connection),
      'databases.moveView': ({ id, to }, connection) =>
        views.move(id, to, connection),
      'databases.deleteView': ({ id }, connection) =>
        views.delete(id, connection),
      'databases.restoreView': ({ snapshot }, connection) =>
        views.restore(snapshot, connection),
    },
  };
}

function fillService({ db, workspace, aiModel, claude }: HostContext) {
  const { connections, identities, projects, usage } = workspace;
  const identity = (id: string | null) =>
    projectIdentity(identities, projects, id);
  return new AiService({
    db,
    claude: claudeAccess(claude),
    ...(aiModel ? { model: aiModel } : {}),
    signIn: (id) => connectionEnv(connections, identity(id).connections.claude),
    usage: {
      store: usage,
      spender: (id) => {
        const who = identity(id);
        return { identityId: who.id, connection: who.connections.claude };
      },
    },
  });
}
