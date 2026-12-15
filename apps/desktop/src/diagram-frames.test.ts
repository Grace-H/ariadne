import { describe, expect, it } from 'vitest';
import { frameMayOpen } from './diagram-frames.ts';

describe('frameMayOpen', () => {
  it('lets the diagram frame load, and no other file of the app', () => {
    expect(frameMayOpen('ariadne-app://app/diagram-frame.html')).toBe(true);
    expect(frameMayOpen('ariadne-app://app/index.html')).toBe(false);
    expect(frameMayOpen('ariadne-app://app/renderer.js')).toBe(false);
    expect(frameMayOpen('ariadne-app://app/diagram-frame.html?x')).toBe(false);
  });

  it('never opens a file from the computer', () => {
    expect(frameMayOpen('file:///app/out/diagram-frame.html')).toBe(false);
    expect(frameMayOpen('file://server/share/x.html')).toBe(false);
  });

  it('leaves other addresses to their own checks', () => {
    expect(frameMayOpen('https://www.youtube-nocookie.com/embed/x')).toBe(true);
    expect(frameMayOpen('ariadne-mail://message/1')).toBe(true);
  });
});
