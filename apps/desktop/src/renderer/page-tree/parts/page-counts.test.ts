// @vitest-environment happy-dom
import { createPageEditor } from '@ariadne/editor';
import { describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { pageCounts, showPageCounts } from './page-counts.ts';

function withEditor(
  html: string,
  run: (editor: ReturnType<typeof createPageEditor>) => void,
) {
  const doc = new Y.Doc();
  const editor = createPageEditor({
    element: document.createElement('div'),
    doc,
  });
  try {
    editor.commands.setContent(html);
    run(editor);
  } finally {
    editor.destroy();
    doc.destroy();
  }
}

describe('pageCounts', () => {
  it('counts an emoji with a skin tone and a joined family as one character each', () => {
    withEditor('<p>a 👋🏽 👨‍👩‍👧</p>', (editor) => {
      expect(pageCounts(editor.state)).toContain('1 word · 5 characters');
    });
  });

  it('counts words in Chinese text and reads a hard break as one character', () => {
    withEditor('<p>日本語のテキスト</p>', (editor) => {
      expect(pageCounts(editor.state)).toMatch(/[2-9]\d* words/);
    });
    withEditor('<p>a<br>b</p>', (editor) => {
      expect(pageCounts(editor.state)).toContain('2 words · 3 characters');
    });
  });

  it('counts a paragraph break as one character and an empty selection of nothing as zero words', () => {
    withEditor('<p>a</p><p>b</p>', (editor) => {
      expect(pageCounts(editor.state)).toContain('2 words · 3 characters');
      editor.commands.selectAll();
      editor.commands.setTextSelection({ from: 1, to: 1 });
      expect(pageCounts(editor.state)).toContain('Page body');
    });
  });
});

describe('showPageCounts', () => {
  it('adds editor listeners while shown and removes every one on close', () => {
    withEditor('<p>a</p>', (editor) => {
      const on = vi.spyOn(editor, 'on');
      const off = vi.spyOn(editor, 'off');
      const menu = document.createElement('div');
      const close = showPageCounts(menu, editor);
      expect(on.mock.calls.map(([name]) => name).sort()).toEqual([
        'selectionUpdate',
        'update',
      ]);
      expect(menu.querySelector('.page-counts')).not.toBeNull();
      close();
      expect(off.mock.calls.map(([name]) => name).sort()).toEqual([
        'selectionUpdate',
        'update',
      ]);
      expect(menu.hasAttribute('aria-describedby')).toBe(false);
    });
  });

  it('runs no timer after close', () => {
    vi.useFakeTimers();
    try {
      withEditor('<p>a</p>', (editor) => {
        const menu = document.createElement('div');
        const close = showPageCounts(menu, editor);
        const note = menu.querySelector('.page-counts')!;
        editor.commands.insertContent(' more words');
        close();
        const before = note.textContent;
        editor.commands.insertContent(' and more');
        vi.advanceTimersByTime(1000);
        expect(note.textContent).toBe(before);
      });
    } finally {
      vi.useRealTimers();
    }
  });
});
