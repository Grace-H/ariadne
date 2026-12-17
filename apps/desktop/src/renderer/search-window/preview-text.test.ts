import { describe, expect, it } from 'vitest';
import { typicalMs } from '../../../../../test-fixtures/timing.ts';
import {
  chatPreview,
  eventPreview,
  firstMatchLine,
  MAX_PREVIEW_LINE_CHARS,
  MAX_PREVIEW_LINES,
  markLine,
  mailPreview,
  previewLines,
  previewTerms,
  runPreview,
} from './preview-text.ts';

describe('previewLines', () => {
  it('keeps one blank line between paragraphs and trims the ends', () => {
    expect(previewLines('\n\none\n\n\n\ntwo  \n\n')).toEqual([
      'one',
      '',
      'two',
    ]);
  });

  it('caps the lines and how long each is', () => {
    const many = Array.from({ length: 1000 }, (_, i) => `line ${i}`).join('\n');
    expect(previewLines(many)).toHaveLength(MAX_PREVIEW_LINES);
    expect(previewLines('x'.repeat(5000))[0]).toHaveLength(
      MAX_PREVIEW_LINE_CHARS,
    );
  });
});

describe('previewTerms', () => {
  it('takes the words and phrases, not what was left out', () => {
    expect(
      previewTerms({
        words: 'lantern  a -boss festival',
        filters: { phrases: ['night market'], excluded: ['boss'] },
      }),
    ).toEqual(['night market', 'lantern', 'festival']);
  });
});

describe('markLine', () => {
  it('marks terms at the start of words, in any case', () => {
    expect(markLine('The Lantern lanterns glow', ['lantern'])).toEqual([
      { text: 'The ', match: false },
      { text: 'Lantern', match: true },
      { text: ' ', match: false },
      { text: 'lantern', match: true },
      { text: 's glow', match: false },
    ]);
  });

  it('does not mark inside a word, and keeps letters that grow when lowered', () => {
    expect(markLine('klantern', ['lantern'])).toEqual([
      { text: 'klantern', match: false },
    ]);
    // `İ` lowercases to two characters; the marks still sit on the right text.
    expect(markLine('İstanbul lantern', ['lantern'])).toEqual([
      { text: 'İstanbul ', match: false },
      { text: 'lantern', match: true },
    ]);
  });

  it('handles empty input and no terms', () => {
    expect(markLine('', ['a'])).toEqual([{ text: '', match: false }]);
    expect(markLine('text', [])).toEqual([{ text: 'text', match: false }]);
  });
});

describe('firstMatchLine', () => {
  it('finds the first line with a match, or the top', () => {
    expect(firstMatchLine(['a', 'b lantern', 'lantern'], ['lantern'])).toBe(1);
    expect(firstMatchLine(['a', 'b'], ['lantern'])).toBe(0);
  });
});

describe('the kinds as previews', () => {
  it('shows a message with its sender and text', () => {
    const doc = mailPreview(
      {
        subject: 'Plans',
        date: '2026-12-01T10:00:00.000Z',
        from: { name: 'Anna', address: 'anna@example.com' },
        text: 'Hello\n\nSee you',
      },
      '1 Dec',
    );
    expect(doc).toEqual({
      title: 'Plans',
      meta: 'Anna <anna@example.com> · 1 Dec',
      lines: ['Hello', '', 'See you'],
    });
  });

  it('shows a chat under who spoke, skipping empty messages', () => {
    const doc = chatPreview('Help', [
      { role: 'user', text: 'Hi' },
      { role: 'assistant', text: '  ' },
      { role: 'assistant', text: 'Hello' },
    ]);
    expect(doc.lines).toEqual(['You', 'Hi', '', 'Assistant', 'Hello']);
  });

  it('shows a run by what was said, not by its tool plumbing', () => {
    const base = { id: 1, runId: 'r1', at: '2026-12-01T10:00:00.000Z' };
    const doc = runPreview('Fix', 'Agent run', [
      { ...base, kind: 'user', text: 'Do it' },
      { ...base, kind: 'text', text: 'Done' },
      {
        ...base,
        kind: 'permission',
        requestId: '00000000-0000-4000-8000-000000000000',
        tool: 'Bash',
        answer: 'asked',
      },
    ]);
    expect(doc.lines).toEqual(['You: Do it', '', 'Done']);
  });

  it('shows an event with where, who and its description', () => {
    const doc = eventPreview(
      {
        id: 'e',
        calendarId: 'c',
        title: 'Standup',
        location: 'Room 4',
        attendees: ['Anna', 'Bo'],
        allDay: false,
        start: '2026-12-01T10:00:00.000Z',
        end: '2026-12-01T10:15:00.000Z',
        callUrl: null,
        notePageId: null,
        description: 'Agenda',
        organizer: 'Anna',
      },
      'Tue 10:00',
    );
    expect(doc.meta).toBe('Tue 10:00');
    expect(doc.lines).toEqual([
      'Where: Room 4',
      'Organiser: Anna',
      'Invited: Anna, Bo',
      '',
      'Agenda',
    ]);
  });
});

describe('marking a long preview', () => {
  it('marks 400 long lines well inside a keystroke', () => {
    const lines = Array.from({ length: 400 }, () =>
      'the lantern parade starts at dusk '.repeat(17),
    );
    const ms = typicalMs(() => {
      for (const line of lines) markLine(line, ['lantern', 'dusk', 'harbour']);
      firstMatchLine(lines, ['harbour']);
    });
    expect(ms).toBeLessThan(60);
  });
});
