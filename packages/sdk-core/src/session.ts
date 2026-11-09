import { Call, DEFAULT_VISIBLE_CAMERA_LIMIT, JetbridgeError, type State, type Source, type RemotePublication, type SharedStageState } from "./index.js";
export interface Participant {
  readonly connection: string;
  readonly subject: string;
  readonly local?: boolean;
}
export interface RemoteTrack {
  readonly id: string;
  readonly track: MediaStreamTrack;
  readonly connection?: string;
}
export interface MeetingSnapshot {
  readonly state: State;
  readonly publications:readonly RemotePublication[];
  readonly participants: readonly Participant[];
  readonly localTracks: Readonly<Partial<Record<Source, MediaStreamTrack>>>;
  readonly remoteTracks: readonly RemoteTrack[];
  /** Visible-camera budget reported by the joined gateway (default before join). */
  readonly visibleCameraLimit: number;
  /** Server-chosen shared stage (undefined before join). */
  readonly sharedStage?: SharedStageState;
  readonly error?: Error & { code?: string };
}
export type SessionCall = Pick<
  Call,
  | "state"
  | "connect"
  | "join"
  | "leave"
  | "publish"
  | "unpublish"
  | "onStateChange"
  | "onError"
  | "onTrack"
  | "onTrackClosed"
  | "onParticipants"
  | "onPublications"
  | "onSharedStage"
  | "restartIce"
  | "setReceiverDemand"
  | "setPins"
  | "inboundStats"
  | "visibleCameraLimit"
  | "sharedStage"
>;
/** Inert, exclusive owner of one Call. All browser work requires an explicit action. */
export class MeetingSession {
  private snapshot: MeetingSnapshot = Object.freeze({
    state: "idle",
    participants: Object.freeze([]),
    publications:Object.freeze([]),
    localTracks: Object.freeze({}),
    remoteTracks: Object.freeze([]),
    visibleCameraLimit: DEFAULT_VISIBLE_CAMERA_LIMIT,
  });
  private listeners = new Set<() => void>();
  private busy = false;
  private activation = 0;
  constructor(private readonly call: SessionCall = new Call()) {
    call.onStateChange = (state) =>
      this.update({
        state,
        ...(state === "closed"
          ? { participants: [], publications:[],localTracks: {}, remoteTracks: [], sharedStage: undefined }
          : {}),
      });
    call.onError = (error) => this.reportError(error);
    call.onSharedStage = (sharedStage) => this.update({ sharedStage });
    call.onPublications=(publications)=>this.update({publications});
    call.onParticipants = (participants) => this.update({ participants });
    call.onTrack = (track, id, connection) =>
      this.update({
        remoteTracks: [
          ...this.snapshot.remoteTracks.filter((t) => t.id !== id),
          { track, id, connection },
        ],
      });
    call.onTrackClosed = (id) =>
      this.update({
        remoteTracks: this.snapshot.remoteTracks.filter((t) => t.id !== id),
      });
  }
  getSnapshot = () => this.snapshot;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private update(patch: Partial<MeetingSnapshot>) {
    this.snapshot = Object.freeze({
      ...this.snapshot,
      ...patch,
      publications:patch.publications?Object.freeze(patch.publications.map(p=>Object.freeze({...p}))):this.snapshot.publications,
      participants: Object.freeze([
        ...(patch.participants ?? this.snapshot.participants),
      ]),
      localTracks: Object.freeze({
        ...(patch.localTracks ?? this.snapshot.localTracks),
      }),
      remoteTracks: Object.freeze([
        ...(patch.remoteTracks ?? this.snapshot.remoteTracks),
      ]),
      visibleCameraLimit: patch.visibleCameraLimit ?? this.snapshot.visibleCameraLimit,
      sharedStage: "sharedStage" in patch ? patch.sharedStage : this.snapshot.sharedStage,
    });
    this.listeners.forEach((fn) => fn());
  }
  reportError = (error: unknown) =>
    this.update({
      error:
        error instanceof Error
          ? error
          : new JetbridgeError("unknown_error", String(error)),
    });
  private async action<T>(fn: () => Promise<T>) {
    try {
      return await fn();
    } catch (e) {
      this.reportError(e);
      throw e;
    }
  }
  setReceiverDemand(...args:Parameters<Call['setReceiverDemand']>){return this.action(()=>this.call.setReceiverDemand(...args));}
  setPins(...args:Parameters<Call['setPins']>){return this.action(()=>this.call.setPins(...args));}
  /** Visible-camera budget most recently reported by the joined gateway. */
  get visibleCameraLimit(){return this.call.visibleCameraLimit ?? DEFAULT_VISIBLE_CAMERA_LIMIT;}
  async join(url: string, grant: Parameters<Call["join"]>[0]) {
    if (
      this.busy ||
      (this.snapshot.state !== "idle" && this.snapshot.state !== "closed")
    )
      throw new JetbridgeError("invalid_state", "Leave before joining");
    this.busy = true;
    const activation = ++this.activation;
    this.update({ error: undefined });
    try {
      await this.action(async () => {
        await this.call.connect(url);
        if (activation !== this.activation) {
          await this.call.leave();
          throw new JetbridgeError(
            "activation_cancelled",
            "Activation was cancelled",
          );
        }
        await this.call.join(grant);
        this.update({ visibleCameraLimit: this.visibleCameraLimit, sharedStage: this.call.sharedStage });
      });
    } finally {
      this.busy = false;
    }
  }
  async setSource(source: Source, enabled: boolean, deviceId?: string) {
    return this.action(async () => {
      if (!enabled) {
        await this.call.unpublish(source);
        const tracks = { ...this.snapshot.localTracks };
        delete tracks[source];
        this.update({ localTracks: tracks });
        return;
      }
      const track = await this.call.publish(source, deviceId);
      track.addEventListener(
        "ended",
        () => {
          if (this.snapshot.localTracks[source] === track) {
            const tracks = { ...this.snapshot.localTracks };
            delete tracks[source];
            this.update({ localTracks: tracks });
          }
        },
        { once: true },
      );
      this.update({
        localTracks: { ...this.snapshot.localTracks, [source]: track },
      });
    });
  }
  async selectDevice(source: "mic" | "camera", deviceId: string) {
    await this.setSource(source, false);
    await this.setSource(source, true, deviceId);
  }
  async devices() {
    return this.action(() => navigator.mediaDevices.enumerateDevices());
  }
  leave = () => {
    this.activation++;
    return this.action(() => this.call.leave());
  };
  restartIce = () => this.action(() => this.call.restartIce());
  inboundStats = () => this.call.inboundStats();
}
/** Detaches playback without stopping the owned track. Rejection is visible to the caller. */
export function attachTrack(
  element: HTMLMediaElement,
  track: MediaStreamTrack,
  onError: (error: unknown) => void,
) {
  const stream = new MediaStream([track]);
  element.srcObject = stream;
  void element.play().catch(onError);
  return () => {
    if (element.srcObject === stream) {
      element.pause();
      element.srcObject = null;
    }
  };
}
