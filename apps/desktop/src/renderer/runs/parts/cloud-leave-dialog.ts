import {
  cloudAllowed,
  type CloudContext,
  type CloudHarness,
  type CloudSource,
  type Project,
} from '@ariadne/contracts';
import type { AriadneBridge } from '../../../ipc.ts';
import { button, el } from '../../dom.ts';
import { modalDialog, setOthersInert } from '../../modal.ts';
import { CLOUD_AGENTS } from '../state/cloud-text.ts';

/** One source's tick, its size and a preview of what would be sent. */
function sourceRow(
  { source, label, chars, preview }: CloudContext['available'][number],
  ticks: Map<CloudSource, HTMLInputElement>,
  approved: CloudContext['approved'],
): HTMLElement {
  // Not asked yet (or asked at an older version): a source starts unticked
  // and is sent only if the user ticks it.
  const box = el('input', {
    type: 'checkbox',
    checked: approved?.includes(source) ?? false,
  });
  ticks.set(source, box);
  const shown = chars > preview.length ? `${preview}…` : preview;
  return el(
    'li',
    { className: 'cloud-leave-source' },
    el(
      'label',
      { className: 'setting-check' },
      box,
      `${label} (${chars.toLocaleString('en')} characters)`,
    ),
    el(
      'details',
      {},
      el('summary', { textContent: 'Preview' }),
      el('pre', { className: 'cloud-leave-preview', textContent: shown }),
    ),
  );
}

/**
 * Asks once per project and agent’s company, before a cloud run, whether to
 * send its work there, saying what goes and what stays, with each of the
 * project’s Instructions and Memory pages to tick on its own. Yes is stored
 * on the project, where Settings › Projects can change it.
 */
export function createLeaveDialog() {
  const title = el('h2', {
    className: 'dialog-title',
    id: 'cloud-leave-title',
    textContent: 'Send runs to the cloud?',
  });
  const name = el('strong');
  const place = el('span');
  const company = el('span');
  const sources = el('ul', { className: 'cloud-leave-list' });
  const sourcesIntro = el('p');
  let ticks = new Map<CloudSource, HTMLInputElement>();
  let settle: ((chosen: CloudSource[] | null) => void) | undefined;
  let opener: Element | null = null;
  const yes = button('Send to the cloud', () => close(true), {
    className: 'primary',
  });
  const element = modalDialog(
    title.id,
    title,
    el(
      'p',
      {},
      'A cloud run works in ',
      place,
      ', so it keeps going with this computer off. For ',
      name,
      ', these go to ',
      company,
      ' and are kept there:',
    ),
    el(
      'ul',
      { className: 'cloud-leave-list' },
      el('li', { textContent: 'the prompt you write,' }),
      el('li', {
        textContent:
          'the project’s repository on GitHub, at the branch you are on,',
      }),
      el('li', { textContent: 'the run’s conversation and its changes.' }),
    ),
    sourcesIntro,
    sources,
    el('p', {
      textContent:
        'Your other pages, tasks, mail and the rest of the workspace stay on this computer. You can change this later in the project’s settings, under Cloud runs.',
    }),
    el(
      'div',
      { className: 'dialog-actions' },
      button('Not now', () => close(false)),
      yes,
    ),
  );

  function close(answer: boolean): void {
    const done = settle;
    settle = undefined;
    if (!done) return;
    element.hidden = true;
    setOthersInert(element, false);
    if (opener instanceof HTMLElement) opener.focus();
    done(
      answer
        ? [...ticks].filter(([, box]) => box.checked).map(([source]) => source)
        : null,
    );
  }

  element.addEventListener('click', (event) => {
    if (event.target === element) close(false);
  });
  element.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    close(false);
  });

  return {
    element,
    /** The sources the user approved (maybe none), or null for no. */
    open(
      project: Project,
      harness: CloudHarness,
      context: CloudContext,
    ): Promise<CloudSource[] | null> {
      close(false);
      name.textContent = project.name;
      place.textContent = CLOUD_AGENTS[harness].place;
      company.textContent = CLOUD_AGENTS[harness].company;
      ticks = new Map();
      sourcesIntro.hidden = context.available.length === 0;
      sourcesIntro.textContent =
        'The project’s own words are only sent if you tick them. They go to the same place and are kept there too:';
      sources.hidden = context.available.length === 0;
      sources.replaceChildren(
        ...context.available.map((each) =>
          sourceRow(each, ticks, context.approved),
        ),
      );
      opener = document.activeElement;
      element.hidden = false;
      setOthersInert(element, true);
      yes.focus();
      return new Promise<CloudSource[] | null>((resolve) => {
        settle = resolve;
      });
    },
    close,
  };
}

/**
 * Whether the project may send this agent's run to the cloud: true when it
 * agreed and approved the sources at this version, else asks, then keeps a
 * yes on the project. False when the user said no.
 */
export async function allowCloud(
  api: { call: AriadneBridge['call'] },
  ask: ReturnType<typeof createLeaveDialog>,
  projectId: string,
  agent: CloudHarness,
): Promise<boolean> {
  // Asked of the host: a window never hears of its own changes, so its
  // list may predate a yes given here or a change in Settings.
  const project = (await api.call('projects.list')).find(
    (p) => p.id === projectId,
  );
  if (!project) return false;
  // What leaves besides the prompt is approved apart, and an approval saved
  // at another version asks again before any source is sent.
  const sources = await api.call('runs.cloudContext', {
    projectId,
    harness: agent,
  });
  if (cloudAllowed(project, agent) && sources.approved !== null) return true;
  const chosen = await ask.open(project, agent, sources);
  if (!chosen) return false;
  await api.call('runs.approveCloudContext', {
    projectId,
    harness: agent,
    sources: chosen,
  });
  if (!cloudAllowed(project, agent))
    await api.call('projects.update', {
      id: projectId,
      ...(agent === 'codex' ? { codexCloudRuns: true } : { cloudRuns: true }),
    });
  return true;
}
