/** The level check before a race: who the grid waits for, and what the phones are told. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PROTOCOL_VERSION } from '../shared/protocol';
import type { HostTransport, Link } from '../shared/net/transport';
import { Signal } from '../shared/signal';
import { KeyboardState } from './input/localInput';
import { PlayerManager } from './playerManager';

function setup() {
  const transport: HostTransport = { onLink: new Signal<Link>(), onStatus: new Signal(), start: async () => {}, destroy: () => {} };
  const players = new PlayerManager(transport, new KeyboardState({ addEventListener: () => {} } as unknown as Window));
  const join = (name: string) => {
    const sent: { t: string; on?: boolean }[] = [];
    const link: Link = { onEvent: new Signal<unknown>(), onInput: new Signal<ArrayBuffer>(), onClose: new Signal<void>(), isOpen: true, sendEvent: (m) => sent.push(m as { t: string }), sendInput: () => {}, close: () => {} };
    transport.onLink.emit(link);
    link.onEvent.emit({ t: 'hello', v: PROTOCOL_VERSION, clientId: name, name, color: 0 });
    return { link, sent };
  };
  return { players, join };
}
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it('waits for every phone, and only for phones that are there', () => {
  const { players, join } = setup();
  const [a, b, c] = ['Ada', 'Ben', 'Cy'].map(join);
  players.setPhase('countdown');
  players.startLevelCheck();
  expect(players.levelPending()).toEqual(['Ada', 'Ben', 'Cy']);
  expect(a.sent).toContainEqual({ t: 'level', on: true });
  a.link.onEvent.emit({ t: 'level' });
  expect(players.levelPending()).toEqual(['Ben', 'Cy']);
  b.link.onClose.emit(); // Ben's phone drops out: nobody waits for it...
  expect(players.levelPending()).toEqual(['Cy']);
  const again = join('Ben'); // ...and it is asked when it comes back
  expect(again.sent).toContainEqual({ t: 'level', on: true });
  expect(players.levelPending()).toContain('Ben');
  players.endLevelCheck();
  expect(players.levelPending()).toEqual([]);
  expect(c.sent).toContainEqual({ t: 'level', on: false });
});

it('tells phones about the pause, also one that joins during it', () => {
  const { players, join } = setup();
  const a = join('Ada');
  players.setPaused(true);
  expect(a.sent).toContainEqual({ t: 'paused', on: true });
  expect(join('Ada').sent).toContainEqual({ t: 'paused', on: true });
  players.setPaused(false);
  expect(join('Ada').sent.some((m) => m.t === 'paused')).toBe(false);
});

it('does not ask a phone that comes back after GO', () => {
  const { players, join } = setup();
  const a = join('Ada');
  players.setPhase('countdown');
  players.startLevelCheck();
  a.link.onClose.emit();
  players.setPhase('race');
  expect(join('Ada').sent.some((m) => m.t === 'level')).toBe(false);
});
