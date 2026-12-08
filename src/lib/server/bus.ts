import { EventEmitter } from 'node:events';

declare global {
  var __eventBus: EventEmitter | undefined;
}

function getBus(): EventEmitter {
  if (!globalThis.__eventBus) {
    const emitter = new EventEmitter();
    emitter.setMaxListeners(200);
    globalThis.__eventBus = emitter;
  }
  return globalThis.__eventBus;
}

export function emitEventUpdated(eventId: string): void {
  getBus().emit(`event:${eventId}`, { ts: Date.now() });
}

export function subscribeEvent(eventId: string, listener: () => void): () => void {
  const bus = getBus();
  const channel = `event:${eventId}`;
  bus.on(channel, listener);
  return () => {
    bus.off(channel, listener);
  };
}
