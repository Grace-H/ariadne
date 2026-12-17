import { MATCH_END, MATCH_START } from '@ariadne/contracts';
import type { PaletteHit } from '../palette-hits.ts';
import type { Shell } from '../shell.ts';
import {
  chatPreview,
  documentPreview,
  eventPreview,
  filePreview,
  mailPreview,
  runPreview,
  type PreviewDoc,
} from './preview-text.ts';

/** The hit's marked snippet as plain text. */
const plain = (text: string) =>
  text.replaceAll(MATCH_START, '').replaceAll(MATCH_END, '');

const longDate = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

/** Whether a result has something to show; commands, tabs and sites have not. */
export function canPreview(hit: PaletteHit | undefined): hit is PaletteHit {
  return (
    hit !== undefined &&
    hit.kind !== 'command' &&
    hit.kind !== 'tab' &&
    hit.kind !== 'site'
  );
}

/**
 * Reads one result for the preview, without changing it: pages and tasks
 * as Markdown, a message without marking it read, a chat, a run's first
 * events, an event's details, the lines found in a file. Undefined for
 * what is gone since the search.
 */
export function loadPreview(
  api: Shell['api'],
  hit: PaletteHit,
): Promise<PreviewDoc | undefined> {
  const place = hit.place ?? '';
  switch (hit.kind) {
    case 'page':
      return api
        .call('pages.markdown', { id: hit.id })
        .then(({ markdown }) =>
          documentPreview(hit.title || 'Untitled', place, markdown),
        );
    case 'task':
      return api
        .call('tasks.markdown', { id: hit.id })
        .then(({ markdown }) =>
          documentPreview(
            `${hit.key ? `${hit.key} ` : ''}${hit.title}`,
            place,
            markdown,
          ),
        );
    case 'mail':
      return api
        .call('mail.get', { id: Number(hit.id), peek: true })
        .then((message) => mailPreview(message, longDate(message.date)));
    case 'chat':
      return api
        .call('conversations.get', { id: hit.id })
        .then(({ conversation, messages }) =>
          chatPreview(conversation.title || hit.title, messages),
        );
    case 'run':
      return api
        .call('runs.get', { id: hit.id })
        .then(({ events }) => runPreview(hit.title, 'Agent run', events));
    case 'event': {
      const { event } = hit;
      if (!event) return Promise.resolve(undefined);
      return api
        .call('calendars.event', {
          calendarId: event.calendarId,
          eventId: event.id,
        })
        .then((found) =>
          found
            ? eventPreview(
                found,
                found.allDay
                  ? new Date(found.start).toLocaleDateString(undefined, {
                      dateStyle: 'full',
                    })
                  : `${longDate(found.start)} to ${longDate(found.end)}`,
              )
            : undefined,
        );
    }
    case 'file':
      return Promise.resolve(
        filePreview(hit.title, hit.path ?? place, plain(hit.snippet)),
      );
    default:
      return Promise.resolve(undefined);
  }
}
