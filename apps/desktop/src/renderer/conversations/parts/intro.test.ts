// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import {
  checkConnections,
  resetConnectionChecks,
} from '../../connection-checks.ts';
import { useConnectionNames } from '../../connection-names.ts';
import { createPicker } from '../../picker/picker.ts';
import { createIntro } from './intro.ts';

const status = (id: string, signedIn: boolean) => ({
  id,
  found: '/bin/' + id,
  version: null,
  account: null,
  fixes: [],
  signedIn,
  problem: signedIn ? null : 'Sign in',
});

function setup() {
  const input = document.createElement('textarea');
  const picker = createPicker({
    choices: [
      { value: '', text: 'Default model · Claude Code' },
      { value: 'codex:', text: 'Default model · Codex' },
    ],
    value: '',
  });
  const opened: string[] = [];
  const intro = createIntro(
    input,
    picker,
    () => undefined,
    (id) => opened.push(id),
  );
  document.body.replaceChildren(input, intro.element);
  const texts = (selector: string) =>
    [...intro.element.querySelectorAll<HTMLElement>(selector)]
      .filter((e) => !e.hidden)
      .map((e) => e.textContent);
  return { input, picker, intro, texts, opened };
}

async function check(...statuses: ReturnType<typeof status>[]) {
  await checkConnections({ call: (async () => statuses) as never });
}

afterEach(() => {
  resetConnectionChecks();
  useConnectionNames({});
});

describe('the intro of a new conversation', () => {
  it('shows no setup shortcut until the checks have answered', async () => {
    const { intro, texts } = setup();
    intro.refresh();
    expect(texts(':scope > button')).toEqual([]);
    await check(status('claude', false), status('codex', false));
    intro.refresh();
    expect(texts(':scope > button')).toEqual(['Connect a tool in Settings']);
  });

  it('offers ready connections, picks both ways and follows a rename', async () => {
    const { picker, intro, texts } = setup();
    await check(status('claude', true), status('codex', true));
    intro.refresh();
    expect(texts('[aria-pressed]')).toEqual(['Claude Code', 'Codex']);
    const codex =
      intro.element.querySelectorAll<HTMLButtonElement>('[aria-pressed]')[1]!;
    codex.click();
    expect(picker.value).toBe('codex:');
    picker.value = '';
    picker.dispatchEvent(new Event('change'));
    intro.refresh();
    expect(codex.getAttribute('aria-pressed')).toBe('false');
    useConnectionNames({ claude: 'Claude at home' });
    intro.refresh();
    expect(texts('[aria-pressed]')).toEqual(['Claude at home', 'Codex']);
  });

  it('keeps the buttons in the picker’s order when one becomes ready later', async () => {
    const { intro, texts } = setup();
    await check(status('claude', false), status('codex', true));
    intro.refresh();
    expect(texts('[aria-pressed]')).toEqual(['Codex']);
    await check(status('claude', true), status('codex', true));
    intro.refresh();
    expect(texts('[aria-pressed]')).toEqual(['Claude Code', 'Codex']);
  });

  it('fills and focuses the question box, keeping a draft', () => {
    const { input, intro } = setup();
    let saved = 0;
    input.addEventListener('input', () => saved++);
    const examples = intro.element.querySelectorAll<HTMLButtonElement>(
      '.chat-examples button',
    );
    expect(examples).toHaveLength(3);
    examples[1]!.click();
    expect(input.value).toBe(examples[1]!.textContent);
    expect(document.activeElement).toBe(input);
    input.value = 'For the launch';
    examples[0]!.click();
    expect(input.value).toBe('For the launch\nWhat needs my attention?');
    expect(saved).toBe(2);
  });
});
