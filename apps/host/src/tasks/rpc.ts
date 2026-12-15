import type {
  HostEvent,
  RpcMethodName,
  TaskArchiveMethods,
  TaskWorkedOutMethods,
} from '@ariadne/contracts';
import { CodeLinks } from '../code-links.ts';
import type { HostContext, HostFeature } from '../host-feature.ts';
import { isAutomated } from '../origins.ts';
import type { PageStore } from '../pages.ts';
import type { RpcHandlers } from '../rpc.ts';
import { storedMarkdown } from '../stored-markdown.ts';
import { BulkTaskChanges } from './bulk.ts';
import { DueClock } from '../due-clock.ts';
import { catchUpInBackground } from './search.ts';
import type { TaskStore } from './store.ts';
import type { TimeEntryStore } from './time.ts';

type TaskMethod = Extract<
  RpcMethodName,
  | `tasks.${string}`
  | `taskLabels.${string}`
  | `sprints.${string}`
  | `milestones.${string}`
  | `taskStatuses.${string}`
  | `customFields.${string}`
  | `timeEntries.${string}`
>;

/** The methods the task store answers; `taskFeature` wires the rest. */
type TaskStoreMethod = Exclude<
  TaskMethod,
  keyof typeof TaskArchiveMethods | keyof typeof TaskWorkedOutMethods
>;

export interface TaskFeatureOptions {
  /** The clock reminders read; tests move it on. */
  now?: () => Date;
  /** Whether reminders and the trash purge run on their own; tests call them. */
  timers?: boolean;
}

/**
 * Tasks, their labels, sprints and time entries. Every client keeps the task list
 * current; there are few enough tasks and description edits that no watch
 * list is needed yet.
 */
export function taskFeature(
  { db, workspace, clients }: Pick<HostContext, 'db' | 'workspace' | 'clients'>,
  { now = () => new Date(), timers = true }: TaskFeatureOptions = {},
): HostFeature<TaskMethod> & { reminders: DueClock } {
  const { tasks, pages, projects } = workspace;
  const { time } = tasks;
  time.follow(tasks);
  tasks.onChange((change) => {
    if (change.kind === 'list') {
      // Every client, the one that made the change too: its windows share
      // one connection, and the version must count every change for each.
      clients.broadcast({
        type: 'event',
        event: 'tasks.changed',
        data: tasks.changes.next(),
      });
      return;
    }
    const event: HostEvent = {
      type: 'event',
      event: 'task.updated',
      data: {
        id: change.id,
        update: Buffer.from(change.update).toString('base64'),
        ...(isAutomated(change.origin) ? { by: 'ai' as const } : {}),
      },
    };
    clients.broadcast(event, (connection) => connection !== change.origin);
  });
  // Every client, the maker too: its other windows show the timer as well.
  time.onChange(({ taskIds }) =>
    clients.broadcast({
      type: 'event',
      event: 'timeEntries.changed',
      data: { taskIds },
    }),
  );
  const reminders = new DueClock({
    name: 'reminders',
    isDue: () => tasks.hasDueReminders(now()),
    due: () =>
      clients.broadcast({
        type: 'event',
        event: 'tasks.remindersDue',
        data: {},
      }),
  });
  if (timers) reminders.every();
  const stopArchiving = timers ? tasks.archive.start(now) : () => {};
  const stopPurging = timers ? tasks.trash.purgeHourly() : () => {};
  const stopCatchUp = timers
    ? catchUpInBackground(db)
    : () => Promise.resolve();
  return {
    reminders,
    handlers: {
      ...taskHandlers({
        tasks,
        bulk: new BulkTaskChanges({ db, tasks }),
        time,
        pages,
        codeLinks: new CodeLinks({ tasks, projects }),
        now,
      }),
      'tasks.workedOut': ({ ids }) => ({ rows: tasks.fields.workedOut(ids) }),
      'tasks.archiveAfter': () => tasks.archive.after(),
      'tasks.unarchive': ({ id }, connection) =>
        tasks.archive.restore(id, connection),
      'tasks.setArchiveAfter': ({ after }) => {
        tasks.archive.setAfter(after, now());
        clients.broadcast({
          type: 'event',
          event: 'tasks.archiveAfterChanged',
          data: { after },
        });
        return after;
      },
    },
    close: () => {
      reminders.close();
      stopArchiving();
      stopPurging();
      return stopCatchUp();
    },
  };
}

/** The `sprints.*` and `milestones.*` methods: thin adapters over their stores. */
function planningHandlers<C>(
  tasks: TaskStore,
): Pick<
  RpcHandlers<C>,
  Extract<
    TaskMethod,
    `sprints.${string}` | `milestones.${string}` | `taskStatuses.${string}`
  >
> {
  return {
    'sprints.list': () => tasks.sprints.list(),
    'sprints.create': (fields, connection) =>
      tasks.sprints.create(fields, connection),
    'sprints.update': ({ id, ...fields }, connection) =>
      tasks.sprints.update(id, fields, connection),
    'sprints.close': ({ id, carryTo }, connection) =>
      tasks.sprints.close(id, carryTo, connection),
    'sprints.delete': ({ id }, connection) => ({
      deleted: tasks.sprints.delete(id, connection),
    }),
    'milestones.list': (params) => tasks.milestones.list(params?.projectId),
    'milestones.create': ({ projectId, ...fields }, connection) =>
      tasks.milestones.create(projectId, fields, connection),
    'milestones.update': ({ id, ...fields }, connection) =>
      tasks.milestones.update(id, fields, connection),
    'milestones.delete': ({ id }, connection) =>
      tasks.milestones.delete(id, connection),
    'milestones.restore': ({ milestone, taskIds }, connection) =>
      tasks.milestones.restore(milestone, taskIds, connection),
    'taskStatuses.list': (params) => tasks.statuses.list(params?.projectId),
    'taskStatuses.customize': ({ projectId }, connection) =>
      tasks.statuses.customize(projectId, connection),
    'taskStatuses.create': (fields, connection) =>
      tasks.statuses.create(fields, connection),
    'taskStatuses.update': ({ id, ...fields }, connection) =>
      tasks.statuses.update(id, fields, connection),
    'taskStatuses.move': ({ id, index }, connection) =>
      tasks.statuses.move(id, index, connection),
    'taskStatuses.remove': ({ id, moveTo }, connection) =>
      tasks.statuses.remove(id, moveTo, connection),
    'taskStatuses.restore': (removed, connection) =>
      tasks.statuses.restore(removed, connection),
  };
}

/**
 * The `tasks.*`, `taskLabels.*`, `sprints.*`, `customFields.*` and
 * `timeEntries.*` RPC methods: thin adapters over the task, sprint, custom
 * field and time entry stores.
 */
function taskHandlers<C>({
  tasks,
  bulk,
  time,
  pages,
  codeLinks,
  now,
}: {
  tasks: TaskStore;
  bulk: BulkTaskChanges;
  time: TimeEntryStore;
  pages: Pick<PageStore, 'list' | 'taskMentions'>;
  codeLinks: Pick<CodeLinks, 'forTask'>;
  now: () => Date;
}): Pick<RpcHandlers<C>, TaskStoreMethod> {
  return {
    'tasks.list': (options) =>
      options?.includeArchived ? tasks.all() : tasks.list(),
    'tasks.search': ({ query, ...scope }) => tasks.search(query, scope),
    'tasks.create': ({ title, ...task }, connection) =>
      tasks.add(title, task, connection),
    'tasks.rename': ({ id, title }, connection) =>
      tasks.rename(id, title, connection),
    'tasks.move': ({ id, status, statusId, index, subtasks }, connection) =>
      tasks.move(id, { status, statusId, index, subtasks }, connection),
    'tasks.setFields': ({ id, ...fields }, connection) =>
      tasks.setFields(id, fields, connection),
    'tasks.changeMany': ({ ids, change }, connection) =>
      bulk.change(ids, change, connection),
    'tasks.undoMany': ({ undo }, connection) => {
      bulk.undo(undo, connection);
      return {};
    },
    'tasks.deleteMany': ({ ids }, connection) => bulk.delete(ids, connection),
    'tasks.dayPlan': ({ day }) =>
      tasks.today.dayPlan(day).map(({ id, done }) => ({ id, done })),
    'tasks.planToday': ({ ids, ...at }, connection) => ({
      changed: tasks.today.plan(ids, at, connection),
    }),
    'tasks.setBlock': ({ blocks, ...link }, connection) =>
      tasks.setBlock(link, blocks, connection),
    'tasks.delete': ({ id }, connection) => ({
      deleted: tasks.trash.put([id], connection).deleted,
    }),
    'tasks.listTrash': () => tasks.trash.list(),
    'tasks.untrash': ({ ids }, connection) => ({
      restored: tasks.trash.untrash(ids, connection),
    }),
    'tasks.deleteForever': ({ id }, connection) => ({
      deleted: tasks.trash.deleteForever(id, connection),
    }),
    'tasks.emptyTrash': ({ ids }, connection) => ({
      deleted: tasks.trash.empty(ids, connection),
    }),
    'tasks.load': ({ id }) => ({
      state: Buffer.from(tasks.load(id)).toString('base64'),
    }),
    'tasks.update': ({ id, update }, connection) => ({
      updatedAt: tasks.applyUpdate(
        id,
        Buffer.from(update, 'base64'),
        connection,
      ),
    }),
    'tasks.mentions': ({ id }) => pages.taskMentions(id),
    'tasks.activity': ({ taskId, before, limit }) =>
      tasks.activity.list(taskId, {
        ...(before === undefined ? {} : { before }),
        ...(limit === undefined ? {} : { limit }),
      }),
    'tasks.comments.add': ({ taskId, state }, connection) =>
      tasks.comments.add(taskId, Buffer.from(state, 'base64'), connection),
    'tasks.comments.edit': ({ id, state }, connection) =>
      tasks.comments.edit(id, Buffer.from(state, 'base64'), connection),
    'tasks.comments.delete': ({ id }, connection) =>
      tasks.comments.delete(id, connection),
    'tasks.comments.restore': ({ id, state }, connection) =>
      tasks.comments.restore(id, Buffer.from(state, 'base64'), connection),
    'tasks.markdown': ({ id }) => ({
      markdown: storedMarkdown(tasks.load(id), { pages, tasks }),
    }),
    'tasks.codeLinks': ({ id, source }) => codeLinks.forTask(id, source),
    'tasks.takeReminders': () => tasks.takeReminders(now()),
    'tasks.nextReminder': () => tasks.nextReminder(),
    'taskLabels.list': () => tasks.labels(),
    'taskLabels.create': ({ name, color }, connection) =>
      tasks.createLabel(name, color, connection),
    'taskLabels.update': ({ id, ...fields }, connection) =>
      tasks.updateLabel(id, fields, connection),
    'taskLabels.delete': ({ id }, connection) => ({
      deleted: tasks.deleteLabel(id, connection),
    }),
    ...planningHandlers(tasks),
    'customFields.list': () => tasks.fields.list(),
    'tasks.properties': () => tasks.fields.properties(),
    'customFields.create': (field, connection) =>
      tasks.fields.create(field, connection),
    'customFields.update': ({ id, ...change }, connection) =>
      tasks.fields.update(id, change, connection),
    'customFields.delete': ({ id }, connection) => ({
      deleted: tasks.fields.delete(id, connection),
    }),
    'timeEntries.list': ({ taskId }) => time.list(taskId),
    'timeEntries.running': () => time.running(),
    'timeEntries.start': ({ taskId }) => time.start(taskId),
    'timeEntries.stop': ({ id }) => time.stop(id),
    'timeEntries.add': ({ taskId, ...times }) => time.add(taskId, times),
    'timeEntries.update': ({ id, ...times }) => time.update(id, times),
    'timeEntries.delete': ({ id }) => ({ deleted: time.delete(id) }),
  };
}
