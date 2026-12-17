import { startHost, type RunningHost } from '@ariadne/host';
import { createHostToken } from '@ariadne/host/token';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocketServer } from 'ws';
import type { HostEvent } from '@ariadne/contracts';
import {
  HostClient,
  messageText,
  type HostConnectionState,
} from './host-client.ts';

let host: RunningHost | undefined;
let client: HostClient | undefined;

afterEach(async () => {
  client?.stop();
  client = undefined;
  await host?.close();
  host = undefined;
});

describe('messageText', () => {
  it('reads every form a ws message comes in', () => {
    const json = '{"id":"1"}';
    expect(messageText(Buffer.from(json))).toBe(json);
    expect(messageText([Buffer.from('{"id"'), Buffer.from(':"1"}')])).toBe(
      json,
    );
    expect(messageText(new TextEncoder().encode(json).buffer)).toBe(json);
  });
});

function waitFor(
  c: HostClient,
  status: HostConnectionState['status'],
): Promise<HostConnectionState> {
  if (c.state.status === status) return Promise.resolve(c.state);
  return new Promise((resolve) => {
    const off = c.onState((state) => {
      if (state.status === status) {
        off();
        resolve(state);
      }
    });
  });
}

describe('HostClient', { timeout: 20_000 }, () => {
  it('reconnects when the host restarts, without being recreated', async () => {
    const token = createHostToken();
    host = await startHost({ databasePath: ':memory:', token, port: 0 });
    const port = host.port;
    const url = host.url;

    client = new HostClient({
      endpoint: async () => ({ url, token }),
      initialRetryMs: 20,
      maxRetryMs: 100,
    });
    const states: string[] = [];
    client.onState((state) => states.push(state.status));
    client.start();

    const first = await waitFor(client, 'connected');
    expect(await client.call('health')).toMatchObject({ status: 'ok' });

    await host.close();
    host = undefined;
    await waitFor(client, 'reconnecting');
    await expect(client.call('health')).rejects.toThrow(/Not connected/);

    host = await startHost({ databasePath: ':memory:', token, port });
    const second = await waitFor(client, 'connected');

    expect(await client.call('health')).toMatchObject({ status: 'ok' });
    expect(second).not.toEqual(first);
    expect(states).toContain('reconnecting');
  });

  it('keeps retrying with a capped delay and reports why', async () => {
    client = new HostClient({
      endpoint: () => Promise.reject(new Error('host is down')),
      initialRetryMs: 5,
      maxRetryMs: 20,
    });
    const delays: number[] = [];
    const reasons = new Set<string | undefined>();
    const fourRetries = new Promise<void>((resolve) => {
      client?.onState((state) => {
        if (state.status !== 'reconnecting') return;
        delays.push(state.retryInMs);
        reasons.add(state.reason);
        if (delays.length === 4) resolve();
      });
    });
    client.start();
    await fourRetries;
    expect(delays).toEqual([5, 10, 20, 20]);
    expect([...reasons]).toEqual(['host is down']);
  });

  it('keeps retrying when the endpoint is not a valid address', async () => {
    client = new HostClient({
      endpoint: async () => ({ url: 'not a url', token: createHostToken() }),
      initialRetryMs: 5,
      maxRetryMs: 10,
    });
    const secondAttempt = new Promise<void>((resolve) => {
      client?.onState((state) => {
        if (state.status === 'reconnecting' && state.attempt === 2) resolve();
      });
    });
    client.start();
    await secondAttempt;
    expect(client.state).toMatchObject({ status: 'reconnecting' });
  });

  it('drops a connection whose host stops answering pings', async () => {
    // A server that accepts the connection and answers health, but never pongs.
    const server = new WebSocketServer({
      host: '127.0.0.1',
      port: 0,
      autoPong: false,
    });
    await new Promise((resolve) => server.once('listening', resolve));
    server.on('connection', (socket) => {
      socket.on('message', (data) => {
        const { id } = JSON.parse(data.toString()) as { id: string };
        socket.send(
          JSON.stringify({
            type: 'response',
            id,
            result: {
              status: 'ok',
              protocolVersion: 1,
              hostVersion: '0.0.0',
              startedAt: '2026-12-08T20:00:00Z',
            },
          }),
        );
      });
    });
    const { port } = server.address() as AddressInfo;
    try {
      client = new HostClient({
        endpoint: async () => ({
          url: `ws://127.0.0.1:${port}`,
          token: createHostToken(),
        }),
        heartbeatMs: 30,
        initialRetryMs: 1000,
      });
      client.start();
      await waitFor(client, 'connected');
      await waitFor(client, 'reconnecting');
    } finally {
      client?.stop();
      for (const socket of server.clients) socket.terminate();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('does not connect with the wrong token', async () => {
    host = await startHost({
      databasePath: ':memory:',
      token: createHostToken(),
      port: 0,
    });
    const url = host.url;
    client = new HostClient({
      endpoint: async () => ({ url, token: createHostToken() }),
      initialRetryMs: 10,
      maxRetryMs: 20,
    });
    client.start();
    await waitFor(client, 'reconnecting');
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(client.state.status).toBe('reconnecting');
  });
  it('waits for a slow send past the usual deadline, and says the outcome is unknown when it gives up', async () => {
    const health = {
      status: 'ok',
      protocolVersion: 1,
      hostVersion: '0.0.0',
      startedAt: '2026-12-08T20:00:00Z',
    };
    const sent = { sentAt: '2026-12-15T10:00:00.000Z', rejected: [] };
    const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
    await new Promise((resolve) => server.once('listening', resolve));
    server.on('error', () => undefined);
    server.on('connection', (socket) => {
      socket.on('error', () => undefined);
      socket.on('message', (data) => {
        const { id, method } = JSON.parse(data.toString()) as {
          id: string;
          method: string;
        };
        const answer = () =>
          socket.send(
            JSON.stringify({
              type: 'response',
              id,
              result: method === 'health' ? health : sent,
            }),
          );
        // The host sends slowly: after the usual deadline, within the send's.
        if (method === 'mail.sendNew') setTimeout(answer, 400);
        else answer();
      });
    });
    const { port } = server.address() as AddressInfo;
    const mail = {
      to: ['ann@example.com'],
      cc: [],
      bcc: [],
      subject: 'Hi',
      text: 'Hello',
    };
    try {
      client = new HostClient({
        endpoint: async () => ({
          url: `ws://127.0.0.1:${port}`,
          token: createHostToken(),
        }),
        callTimeoutMs: 150,
        sendTimeoutMs: 3000,
      });
      client.start();
      await waitFor(client, 'connected');
      await expect(client.call('mail.sendNew', mail)).resolves.toEqual(sent);
      const short = new HostClient({
        endpoint: async () => ({
          url: `ws://127.0.0.1:${port}`,
          token: createHostToken(),
        }),
        callTimeoutMs: 3000,
        sendTimeoutMs: 100,
      });
      try {
        short.start();
        await waitFor(short, 'connected');
        await expect(short.call('mail.sendNew', mail)).rejects.toThrow(
          /not known if it was sent/,
        );
      } finally {
        short.stop();
      }
    } finally {
      client?.stop();
      for (const socket of server.clients) socket.terminate();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('reads answers that came while the main process was held before a call times out', async () => {
    const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
    await new Promise((resolve) => server.once('listening', resolve));
    server.on('error', () => undefined);
    /** Holds the event loop once the second answer is written. */
    let holdAfterAnswer = false;
    let answered = 0;
    /** Methods the stand-in host leaves unanswered. */
    const silent = new Set(['shortcuts.list']);
    server.on('connection', (socket) => {
      socket.on('error', () => undefined);
      socket.on('message', (data) => {
        const { id, method } = JSON.parse(data.toString()) as {
          id: string;
          method: string;
        };
        if (silent.has(method)) return;
        socket.send(
          JSON.stringify({
            type: 'response',
            id,
            result: {
              status: 'ok',
              protocolVersion: 1,
              hostVersion: '0.0.0',
              startedAt: '2026-12-08T20:00:00Z',
            },
          }),
          () => {
            if (!holdAfterAnswer || ++answered < 2) return;
            holdAfterAnswer = false;
            // The answer is on the socket, unread: hold past the deadline.
            const until = performance.now() + 1300;
            while (performance.now() < until) {
              // Busy, as a synchronous copy or a slow start would be.
            }
          },
        );
      });
    });
    const { port } = server.address() as AddressInfo;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      client = new HostClient({
        endpoint: async () => ({
          url: `ws://127.0.0.1:${port}`,
          token: createHostToken(),
        }),
        callTimeoutMs: 100,
      });
      client.start();
      await waitFor(client, 'connected');
      // Without a hold, a call left unanswered still times out.
      await expect(client.call('shortcuts.list')).rejects.toThrow(
        /shortcuts.list timed out/,
      );
      holdAfterAnswer = true;
      const [first, second, unanswered] = await Promise.allSettled([
        client.call('health'),
        client.call('health'),
        client.call('shortcuts.list'),
      ]);
      expect(first).toMatchObject({ status: 'fulfilled' });
      expect(second).toMatchObject({ status: 'fulfilled' });
      // Held too, but never answered: it times out after the grace.
      expect(unanswered).toMatchObject({
        status: 'rejected',
        reason: { message: 'shortcuts.list timed out' },
      });
      // Said once for the hold, however many calls it held.
      const held = warn.mock.calls.filter(([text]) =>
        String(text).includes('main process was held'),
      );
      expect(held).toHaveLength(1);
    } finally {
      warn.mockRestore();
      client?.stop();
      for (const socket of server.clients) socket.terminate();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("passes on events the host pushes about other clients' changes", async () => {
    const token = createHostToken();
    host = await startHost({ databasePath: ':memory:', token, port: 0 });
    const url = host.url;
    client = new HostClient({ endpoint: async () => ({ url, token }) });
    const other = new HostClient({ endpoint: async () => ({ url, token }) });
    try {
      const events: HostEvent[] = [];
      client.onEvent((event) => events.push(event));
      client.start();
      other.start();
      await waitFor(client, 'connected');
      await waitFor(other, 'connected');

      const page = await other.call('pages.create', { title: 'Shared' });
      await client.call('pages.watch', { ids: [page.id] });
      await other.call('pages.update', { id: page.id, update: 'AAA=' });
      // An answer to our own call arrives after the earlier events.
      await client.call('health');
      expect(events).toEqual([
        {
          type: 'event',
          event: 'pages.changed',
          data: {
            version: 1,
            rows: {
              changed: [expect.objectContaining({ id: page.id })],
              removed: [],
            },
            trash: false,
          },
        },
        {
          type: 'event',
          event: 'page.updated',
          data: { id: page.id, update: 'AAA=' },
        },
      ]);
    } finally {
      other.stop();
    }
  });
});
