import { isArchived } from '@ariadne/contracts';
import type { AriadneBridge } from '../../ipc.ts';
import type { Asked } from '../latest-answer.ts';
import type { Picker } from '../picker/picker.ts';

/** Use current projects even if a window's sidebar has not caught up yet. */
export async function loadTemplates(
  api: Pick<AriadneBridge, 'call'>,
  project: Picker,
  asked: Asked,
  selected?: string,
) {
  const projects = await api.call('projects.list');
  if (asked.stale()) return;
  project.setChoices(
    projects
      .filter((p) => !isArchived(p) && (!selected || p.id === selected))
      .map((p) => ({ text: p.name, value: p.id })),
  );
  const projectId = project.value;
  const templates = projectId
    ? await api.call('taskTemplates.list', { projectId })
    : [];
  if (!asked.stale()) return templates;
}
