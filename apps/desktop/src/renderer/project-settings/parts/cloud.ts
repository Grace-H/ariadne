import type {
  CloudContext,
  CloudHarness,
  CloudSource,
  Project,
} from '@ariadne/contracts';
import { el } from '../../dom.ts';
import { latestAnswerPer } from '../../latest-answer.ts';
import type { ProjectSettingsGroup } from '../group.ts';

/** Each agent's tick, the field it is kept in and what it is called. */
const TICKS: readonly {
  harness: CloudHarness;
  field: 'cloudRuns' | 'codexCloudRuns';
  name: string;
}[] = [
  { harness: 'claude', field: 'cloudRuns', name: 'Claude Code' },
  { harness: 'codex', field: 'codexCloudRuns', name: 'Codex' },
];

/**
 * Whether the project may send Claude Code runs to claude.ai and Codex runs
 * to Codex Cloud, each agent's on its own, and which of the project's
 * Instructions and Memory they are told. A project asks the first time;
 * here the user can change those answers either way.
 */
export const cloudGroup: ProjectSettingsGroup = {
  id: 'cloud',
  title: 'Cloud runs',
  settings: [
    {
      label: 'Cloud runs',
      help: 'Whether the project may send runs to claude.ai or Codex Cloud.',
      keywords: ['claude.ai', 'codex cloud', 'remote', 'cloud'],
      anchor: 'project-settings-cloud',
    },
  ],
  mount(context) {
    /** What each project's cloud runs of each agent would send, as last heard. */
    const contexts = new Map<string, CloudContext>();
    const loads = latestAnswerPer<string>();
    const keyOf = (project: Project, harness: CloudHarness) =>
      `${project.id}:${harness}`;

    function load(project: Project, harness: CloudHarness): void {
      const key = keyOf(project, harness);
      const asked = loads.ask(key);
      context.api
        .call('runs.cloudContext', { projectId: project.id, harness })
        .then(
          (answer) => {
            if (asked.stale()) return;
            contexts.set(key, answer);
            context.redraw();
          },
          () => {
            // The tick still works; the sources show once the host answers.
          },
        );
    }

    /** The agent's sources, each ticked when approved; none when nothing is sent. */
    function sources(project: Project, harness: CloudHarness): HTMLElement[] {
      const known = contexts.get(keyOf(project, harness));
      if (!known) {
        load(project, harness);
        return [];
      }
      const approved = known.approved ?? [];
      const rows = known.available.map(({ source, label }) => {
        const box = el('input', {
          type: 'checkbox',
          checked: approved.includes(source),
        });
        box.dataset['focusKey'] = `cloud:${harness}:${source}`;
        box.addEventListener('change', () => {
          const now = contexts.get(keyOf(project, harness))?.approved ?? [];
          const next: CloudSource[] = box.checked
            ? [...now, source]
            : now.filter((each) => each !== source);
          loads.drop(keyOf(project, harness));
          context.api
            .call('runs.approveCloudContext', {
              projectId: project.id,
              harness,
              sources: next,
            })
            .then((answer) => {
              contexts.set(keyOf(project, harness), answer);
              context.redraw();
            })
            .catch((error: unknown) => {
              context.onError(error);
              context.redraw();
            });
        });
        return el(
          'label',
          { className: 'setting-check' },
          box,
          `Send ${label}`,
        );
      });
      const note =
        known.approved === null
          ? 'Nothing but the prompt is sent until you tick a source here or approve it in the next cloud run’s question.'
          : rows.length === 0
            ? 'This project has no Instructions or Memory to send.'
            : '';
      return [
        ...rows,
        ...(note ? [el('p', { className: 'hint', textContent: note })] : []),
      ];
    }
    function tick(
      project: Project,
      { harness, field, name }: (typeof TICKS)[number],
    ): HTMLElement {
      const box = el('input', { type: 'checkbox', checked: project[field] });
      box.dataset['focusKey'] = `cloud:${harness}`;
      box.addEventListener('change', () => {
        context
          .save(
            project.id,
            field === 'cloudRuns'
              ? { cloudRuns: box.checked }
              : { codexCloudRuns: box.checked },
          )
          .catch((error: unknown) => {
            context.onError(error);
            // Back to what is stored.
            context.redraw();
          });
      });
      return el(
        'label',
        { className: 'setting-check' },
        box,
        `Send ${name} runs to the cloud`,
      );
    }

    return {
      draw: (project) => [
        el('p', {
          className: 'settings-intro',
          textContent:
            'A cloud run keeps going with this computer off. Its prompt, the project’s GitHub repository and the run’s conversation go to Anthropic (Claude Code) or OpenAI (Codex) and are kept there. The project’s Instructions and Memory go only if you tick them below; other pages, tasks and mail stay here.',
        }),
        ...TICKS.flatMap((each) => [
          tick(project, each),
          ...(project[each.field] ? sources(project, each.harness) : []),
        ]),
      ],
      hide() {
        loads.drop();
        contexts.clear();
      },
    };
  },
};
