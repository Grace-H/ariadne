import { describe, expect, it } from 'vitest';
import { canCreate, createParams, stepsFor, type Answers } from './answers.ts';

const blank: Answers = {
  name: '  Game ',
  icon: '🎮',
  kind: 'game',
  code: 'none',
  folders: ['/home/me/game'],
  identityId: '',
  instructionsFrom: '',
};

describe('the New project steps', () => {
  it('skip the choices there is nothing to choose from', () => {
    expect(stepsFor({ identities: false, otherProjects: false })).toEqual([
      'name',
      'code',
    ]);
    expect(stepsFor({ identities: true, otherProjects: true })).toEqual([
      'name',
      'code',
      'identity',
      'instructions',
    ]);
  });
});

describe('the project it creates', () => {
  it('needs a name', () => {
    expect(canCreate(blank)).toBe(true);
    expect(canCreate({ ...blank, name: '   ' })).toBe(false);
  });

  it('links folders only when that was the choice', () => {
    expect(createParams(blank)).toEqual({
      name: 'Game',
      icon: '🎮',
      kind: 'game',
      folders: [],
    });
    expect(createParams({ ...blank, code: 'link' }).folders).toEqual([
      '/home/me/game',
    ]);
    expect(createParams({ ...blank, code: 'clone' }).folders).toEqual([]);
  });

  it('names an identity and a project to copy from only when chosen', () => {
    expect(
      createParams({ ...blank, identityId: 'i-1', instructionsFrom: 'p-1' }),
    ).toMatchObject({ identityId: 'i-1', instructionsFrom: 'p-1' });
    expect(createParams(blank)).not.toHaveProperty('identityId');
    expect(createParams(blank)).not.toHaveProperty('instructionsFrom');
  });
});
