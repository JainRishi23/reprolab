import { EventEmitter } from 'node:events';

/**
 * Tells open live streams that a run has changed.
 *
 * This lives in memory, which is fine because the free Render plan runs
 * exactly one copy of the API. It is only a speed-up: every stream also
 * re-reads the database on a timer, so a missed signal is never a wrong page.
 * With more than one server this would become Redis pub/sub or MongoDB
 * change streams.
 */
export class RunStream {
  private readonly emitter = new EventEmitter();
  private openStreams = 0;

  constructor(private readonly maxStreams = 50) {
    this.emitter.setMaxListeners(0);
  }

  publish(runId: string): void {
    this.emitter.emit(runId);
  }

  /**
   * Returns a function that ends the subscription, or `null` when too many
   * streams are already open. The limit protects the 512 MB server.
   */
  subscribe(runId: string, listener: () => void): (() => void) | null {
    if (this.openStreams >= this.maxStreams) return null;
    this.openStreams += 1;
    this.emitter.on(runId, listener);
    let closed = false;
    return () => {
      if (closed) return;
      closed = true;
      this.openStreams -= 1;
      this.emitter.off(runId, listener);
    };
  }

  get openStreamCount(): number {
    return this.openStreams;
  }
}
