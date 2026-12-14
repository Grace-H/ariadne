import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { mailLinkUrl } from '@ariadne/contracts';
import { describe, expect, it } from 'vitest';
import { mailNavigation, mailPage, mailPolicy } from './frame.ts';

describe('mailPolicy', () => {
  it('loads nothing from the web until the user asks for images', () => {
    const policy = mailPolicy(false);
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain('img-src data:;');
    expect(mailPolicy(true)).toContain('img-src data: https: http:;');
  });

  const page = mailPage({ html: '<p>Hello</p>', text: '' });
  const start = page.indexOf('<script>') + '<script>'.length;
  const script = page.slice(start, page.indexOf('</script>', start));

  it('allows only the fixed key listener in the sandbox', () => {
    const policy = mailPolicy(false);
    const hash = createHash('sha256').update(script).digest('base64');
    expect(policy).toContain(`script-src 'sha256-${hash}';`);
    expect(policy).toMatch(/sandbox allow-scripts$/);
  });

  it('forwards only trusted mail shortcuts outside fields', () => {
    const sent: string[] = [];
    const window: { onkeydown(event: object): void } = {
      onkeydown: () => undefined,
    };
    const parent = { postMessage: (key: string) => sent.push(key) };
    runInNewContext(script, { window, parent });
    const press = (key: string, fields: object = {}) =>
      window.onkeydown({
        key,
        isTrusted: true,
        target: { closest: () => null },
        preventDefault: () => undefined,
        ...fields,
      });
    press('j', {
      target: { closest: (selector: string) => selector.includes('input') },
    });
    press('k', { target: { isContentEditable: true } });
    press('Escape', { isTrusted: false });
    press('j', { repeat: true });
    press('k', { ctrlKey: true });
    press('Enter');
    press('j');
    press('K');
    press('Escape');
    press('u', { metaKey: true });
    expect(sent).toEqual(['j', 'k', 'Escape', 'Ctrl+u']);
  });
});

describe('mailNavigation', () => {
  const frame = 'ariadne-mail://message/3';

  it('opens a clicked web link outside the app', () => {
    expect(mailNavigation(frame, mailLinkUrl('https://example.com/'))).toEqual({
      kind: 'open',
      url: 'https://example.com/',
    });
  });

  it('lets a message frame show messages and nothing else', () => {
    expect(mailNavigation(frame, 'ariadne-mail://message/3?images=1')).toEqual({
      kind: 'allow',
    });
    expect(mailNavigation(frame, 'https://example.com/')).toEqual({
      kind: 'block',
    });
    expect(mailNavigation(frame, mailLinkUrl('javascript:alert(1)'))).toEqual({
      kind: 'block',
    });
  });

  it('leaves other frames alone', () => {
    expect(
      mailNavigation(
        'https://www.youtube-nocookie.com/embed/x',
        'https://example.com/',
      ),
    ).toEqual({ kind: 'allow' });
    expect(mailNavigation(undefined, 'https://example.com/')).toEqual({
      kind: 'allow',
    });
  });
});

describe('mailPage', () => {
  it('shows text-only mail as escaped text', () => {
    const page = mailPage({
      html: null,
      text: '<script>alert(1)</script> & "x"',
    });
    expect(page).toContain(
      '&#60;script&#62;alert(1)&#60;/script&#62; &#38; &#34;x&#34;',
    );
    // The one script is the fixed key listener, never the message's.
    expect(page.match(/<script/g)).toHaveLength(1);
    expect(page).not.toContain('<script>alert');
  });

  it('puts sanitised HTML in a light page', () => {
    expect(mailPage({ html: '<p>Hi</p>', text: 'Hi' })).toContain(
      '<body><p>Hi</p></body>',
    );
  });
});
