import {randomBytes} from 'node:crypto';

export const signalingGraceMs = 75_000;
const replayBudget = 192 * 1024;

export class SignalingContinuity {
  readonly key = randomBytes(32).toString('base64url');
  private cursor = 0;
  private bytes = 0;
  private frames: {seq: number; frame: string; bytes: number}[] = [];
  timer?: ReturnType<typeof setTimeout>;
  rebinding = false;

  record(message: object): string {
    const seq = ++this.cursor;
    const frame = JSON.stringify({...message, seq});
    const bytes = Buffer.byteLength(frame);
    this.frames.push({seq, frame, bytes});
    this.bytes += bytes;
    let dropped = 0;
    while (this.bytes > replayBudget) this.bytes -= this.frames[dropped++].bytes;
    if (dropped) this.frames.splice(0, dropped);
    return frame;
  }

  replay(cursor: unknown): string[] | undefined {
    const oldest = this.frames[0]?.seq ?? this.cursor + 1;
    if (typeof cursor !== 'number' || !Number.isSafeInteger(cursor) ||
        cursor < oldest - 1 || cursor > this.cursor) return undefined;
    return this.frames.filter(frame => frame.seq > cursor).map(frame => frame.frame);
  }
}
