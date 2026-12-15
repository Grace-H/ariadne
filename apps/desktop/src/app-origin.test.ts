import { describe, expect, it } from 'vitest';
import { appFile } from './app-origin.ts';

describe('appFile', () => {
  it('names the window page, its script, sheets and fonts', () => {
    expect(appFile('ariadne-app://app/')?.file).toBe('index.html');
    expect(appFile('ariadne-app://app/index.html')?.type).toContain('html');
    expect(appFile('ariadne-app://app/renderer.js')?.type).toContain(
      'javascript',
    );
    expect(appFile('ariadne-app://app/styles.css')?.type).toContain('css');
    expect(
      appFile('ariadne-app://app/fonts/katex/KaTeX_Main-Regular.woff2'),
    ).toBeDefined();
    expect(appFile('ariadne-app://app/fonts/inter-latin.woff2')?.type).toBe(
      'font/woff2',
    );
  });

  it('refuses everything else', () => {
    for (const url of [
      'ariadne-app://app/main.js',
      'ariadne-app://app/preload.cjs',
      'ariadne-app://app/host/main.mjs',
      'ariadne-app://app/fonts/LICENSE-Inter.txt',
      'ariadne-app://app/fonts/../main.js',
      'ariadne-app://app/%2e%2e/main.js',
      'ariadne-app://app/fonts/%2e%2e/main.js',
      'ariadne-app://app/fonts/katex/x/y.woff2',
      'ariadne-app://other/index.html',
      'ariadne-app://app/index.html?x=1',
      'file:///app/index.html',
      'not a url',
    ]) {
      expect(appFile(url), url).toBeUndefined();
    }
  });
});
