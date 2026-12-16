import { z } from 'zod';
import { PropertyId, PropertyValue, type PropertyType } from './databases.ts';

export const canFill = (type: PropertyType) =>
  [
    'text',
    'number',
    'select',
    'multiSelect',
    'status',
    'url',
    'email',
    'phone',
    'date',
  ].includes(type);

export const FillSetup = z.object({
  prompt: z.string().trim().min(1).max(2000),
  refresh: z.boolean(),
});
export type FillSetup = z.infer<typeof FillSetup>;

export const FillRequest = z.discriminatedUnion('action', [
  z.object({ action: z.literal('status') }),
  z.object({ action: z.literal('start'), setup: FillSetup.optional() }),
  z.object({ action: z.literal('stop') }),
  z.object({ action: z.literal('clear') }),
  z.object({
    action: z.literal('undo'),
    rowId: z.uuid(),
    expected: PropertyValue,
  }),
]);
export type FillRequest = z.infer<typeof FillRequest>;
export const FillProgress = z.object({
  setup: FillSetup.nullable(),
  running: z.boolean(),
  total: z.number(),
  processed: z.number(),
  changed: z.number(),
  message: z.string(),
});
export type FillProgress = z.infer<typeof FillProgress>;

export const DatabaseFillMethods = {
  'databases.fill': {
    params: z.object({ propertyId: PropertyId, request: FillRequest }),
    result: FillProgress,
  },
};
