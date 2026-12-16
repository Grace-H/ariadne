// @vitest-environment happy-dom
import type { Project } from '@ariadne/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ASK_DRAFTS_KEY, askDraft, keepAskDraft } from './ask-draft.ts';
import { createAskBox } from './ask-box.ts';

const project = (id: string, name: string): Project =>
  ({ id, name, icon: '', archivedAt: null }) as Project;

class MemoryStorage {
  data = new Map<string, string>();
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.data.set(key, value);
  }
}

function setup({ connected = true, accepts = true } = {}) {
  document.body.innerHTML = '<details id="trash"></details>';
  const storage = new MemoryStorage();
  let chosen: Project | undefined = project('orchid', 'Orchid');
  const ask = vi.fn(() => accepts);
  const showNotice = vi.fn();
  const box = createAskBox({
    after: document.getElementById('trash')!,
    project: () => chosen,
    connected: () => connected,
    ask,
    showNotice,
    storage,
  });
  const input = box.element.querySelector('input')!;
  const type = (text: string) => {
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const submit = () =>
    box.element.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    );
  return {
    box,
    input,
    ask,
    showNotice,
    storage,
    type,
    submit,
    choose(next: Project | undefined) {
      chosen = next;
      box.render();
    },
  };
}

describe('the Ask box', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('sits right after Trash and says which project it asks about', () => {
    const { box, input } = setup();
    expect(document.getElementById('trash')?.nextElementSibling).toBe(
      box.element,
    );
    expect(input.placeholder).toBe('Ask about Orchid');
    expect(input.getAttribute('aria-label')).toBe('Ask about Orchid');
  });

  it('sends the question and empties the box', () => {
    const { ask, input, type, submit, storage } = setup();
    type('  what is left to do?  ');
    submit();
    expect(ask).toHaveBeenCalledWith('what is left to do?');
    expect(input.value).toBe('');
    expect(askDraft(storage, 'orchid')).toBe('');
  });

  it('sends nothing for an empty box', () => {
    const { ask, type, submit } = setup();
    type('   ');
    submit();
    expect(ask).not.toHaveBeenCalled();
  });

  it('keeps what is typed as a draft for each project', () => {
    const { input, type, choose } = setup();
    type('draft for Orchid');
    choose(project('game', 'Game'));
    expect(input.value).toBe('');
    expect(input.placeholder).toBe('Ask about Game');
    type('draft for Game');
    choose(project('orchid', 'Orchid'));
    expect(input.value).toBe('draft for Orchid');
    choose(undefined);
    expect(input.placeholder).toBe('Ask about all projects');
    expect(input.value).toBe('');
    choose(project('game', 'Game'));
    expect(input.value).toBe('draft for Game');
  });

  it('brings the draft back after a restart', () => {
    const first = setup();
    first.type('still thinking');
    document.body.innerHTML = '<details id="trash"></details>';
    const again = createAskBox({
      after: document.getElementById('trash')!,
      project: () => project('orchid', 'Orchid'),
      connected: () => true,
      ask: vi.fn(() => true),
      showNotice: vi.fn(),
      storage: first.storage,
    });
    expect(again.element.querySelector('input')!.value).toBe('still thinking');
  });

  it('leaves what is typed alone when the sidebar draws again', () => {
    const { input, type, box } = setup();
    type('half a question');
    input.focus();
    box.render();
    box.render();
    expect(input.value).toBe('half a question');
    expect(document.activeElement).toBe(input);
  });

  it('keeps the question and says so when the host is away', () => {
    const { ask, showNotice, input, type, submit } = setup({
      connected: false,
    });
    type('hello?');
    submit();
    expect(ask).not.toHaveBeenCalled();
    expect(showNotice).toHaveBeenCalledWith(
      'The assistant needs the host. Your question is kept.',
    );
    expect(input.value).toBe('hello?');
  });

  it('keeps the question when the assistant could not take it', () => {
    const { input, type, submit, storage } = setup({ accepts: false });
    type('busy?');
    submit();
    expect(input.value).toBe('busy?');
    expect(askDraft(storage, 'orchid')).toBe('busy?');
  });

  it('rests the send button until there is something to send', () => {
    const { box, type } = setup();
    const send = box.element.querySelector('button')!;
    expect(send.getAttribute('aria-disabled')).toBe('true');
    type('a');
    expect(send.getAttribute('aria-disabled')).toBe('false');
  });

  it('focuses the box', () => {
    const { box, input } = setup();
    box.focus();
    expect(document.activeElement).toBe(input);
  });
});

describe('Ask drafts', () => {
  it('keeps a few, the newest last, and drops empty ones', () => {
    const storage = new MemoryStorage();
    for (let i = 0; i < 60; i += 1) keepAskDraft(storage, `p${i}`, `q${i}`);
    expect(askDraft(storage, 'p0')).toBe('');
    expect(askDraft(storage, 'p59')).toBe('q59');
    keepAskDraft(storage, 'p59', '  ');
    expect(askDraft(storage, 'p59')).toBe('');
    expect(
      Object.keys(JSON.parse(storage.getItem(ASK_DRAFTS_KEY)!)),
    ).toHaveLength(49);
  });

  it('ignores a stored value it does not understand', () => {
    const storage = new MemoryStorage();
    storage.setItem(ASK_DRAFTS_KEY, '{"orchid": 3}');
    expect(askDraft(storage, 'orchid')).toBe('');
    storage.setItem(ASK_DRAFTS_KEY, 'not json');
    expect(askDraft(storage, 'orchid')).toBe('');
    keepAskDraft(storage, 'orchid', 'fresh');
    expect(askDraft(storage, 'orchid')).toBe('fresh');
  });
});
