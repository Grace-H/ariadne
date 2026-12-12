import { describe, expect, it } from 'vitest';
import { resourcePartName, resourceUse } from './resources.ts';

describe('resource use', () => {
  const host = {
    host: { memoryMb: 100, cpuPercent: 1 },
    programs: { memoryMb: 50, cpuPercent: 0.5, count: 2 },
  };

  it('orders the parts, rounds them and adds them up', () => {
    const use = resourceUse(
      [
        { id: 'app', memoryMb: 10.26, cpuPercent: 0.24, count: 1 },
        { id: 'windows', memoryMb: 20.04, cpuPercent: 1.04, count: 1 },
      ],
      host,
    );
    expect(use.lines.map((line) => line.id)).toEqual([
      'windows',
      'host',
      'programs',
      'app',
    ]);
    expect(use.memoryMb).toBe(180.3);
    expect(use.cpuPercent).toBe(2.7);
    expect(use.host).toBe('connected');
  });

  it('has no total CPU while one part cannot say, and no host parts without the host', () => {
    const use = resourceUse([
      { id: 'app', memoryMb: 10, cpuPercent: null, count: 1 },
    ]);
    expect(use.cpuPercent).toBeNull();
    expect(use.lines).toHaveLength(1);
    expect(use.host).toBe('not connected');
  });

  it('names counted parts with their count only', () => {
    expect(
      resourcePartName({ id: 'web', memoryMb: 1, cpuPercent: 0, count: 3 }),
    ).toBe('Web pages (3)');
    expect(
      resourcePartName({ id: 'host', memoryMb: 1, cpuPercent: 0, count: 1 }),
    ).toBe('Background service');
  });
});
