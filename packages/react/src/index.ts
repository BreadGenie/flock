import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { MeetingSession, attachTrack } from "@jetbridge/sdk-core";
export { MeetingSession } from "@jetbridge/sdk-core";
export { DEFAULT_VISIBLE_CAMERA_LIMIT } from "@jetbridge/sdk-core";
export type {
  CallOptions,
  JoinGrant,
  SessionIdentity,
  MeetingSnapshot,
  Caption,
  CaptionEvent,
  CaptionStatus,
  CaptionsState,
  Participant,
  RemoteTrack,
  RemotePublication,
  SharedStageState,
} from "@jetbridge/sdk-core";
const Context = createContext<MeetingSession | null>(null);
/** Owns exactly one session for this provider lifetime. Session prop is initial-only. */
export function MeetingProvider({
  session: initial,
  children,
}: {
  session?: MeetingSession;
  children?: ReactNode;
}) {
  const [session] = useState(() => initial ?? new MeetingSession());
  useEffect(
    () => () => {
      void session.leave().catch(session.reportError);
    },
    [session],
  );
  return createElement(Context.Provider, { value: session }, children);
}
export function useMeeting() {
  const session = useContext(Context);
  if (!session) throw new Error("MeetingProvider is required");
  const snapshot = useSyncExternalStore(
    session.subscribe,
    session.getSnapshot,
    session.getSnapshot,
  );
  return { session, snapshot };
}
/** Borrowed playback ref; core owns automatic playback and teardown. */
export function useTrack(track: MediaStreamTrack | undefined) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (track && ref.current) return attachTrack(ref.current, track, () => {});
  }, [track]);
  return ref;
}

export { REACTION_EMOJI } from "@jetbridge/sdk-core";
export type { Poll, DailyState, ChatMessage, RaisedHand, Reaction, ReactionEmoji } from "@jetbridge/sdk-core";

export type { ParticipantRole, AdmissionState, LobbyEntry, LobbyState } from "@jetbridge/sdk-core";

export type {DeviceStorage,LocalInput,MediaProcessor,ProcessorContext,ProcessorError} from "@jetbridge/sdk-core";

export type { RoomDataState, DataEntry, DataPolicy, DataValue, DataWrite, DataDelta } from "@jetbridge/sdk-core";
