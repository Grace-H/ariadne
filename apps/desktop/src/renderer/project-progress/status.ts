import { ProjectStatus } from '@ariadne/contracts';
import type { IconName } from '../icons.ts';

export const statusIcons: Record<ProjectStatus, IconName> = {
  'On track': 'check',
  'At risk': 'statusDoing',
  'Off track': 'statusCancelled',
  Done: 'statusDone',
};
export const statusChoices = ProjectStatus.options.map((value) => ({
  value,
  text: value,
  icon: statusIcons[value],
}));
