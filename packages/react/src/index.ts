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
  MeetingSnapshot,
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
/** Per-element playback state, independent of session media health. */
export function usePlaybackTrack(track: MediaStreamTrack | undefined) {
  const ref = useRef<HTMLVideoElement>(null);
  const attachment = useRef<ReturnType<typeof attachTrack> | undefined>(undefined);
  const [blocked,setBlocked] = useState(false);
  useEffect(() => {
    setBlocked(false);
    if (!track || !ref.current) return;
    const owned = attachTrack(ref.current, track, () => {}, setBlocked);
    attachment.current = owned;
    return () => { owned(); if(attachment.current===owned)attachment.current=undefined; };
  }, [track]);
  return {ref,blocked,retry:()=>attachment.current?.retry()};
}
export function useTrack(track: MediaStreamTrack | undefined) {
  return usePlaybackTrack(track).ref;
}
