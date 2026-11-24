export type CaptureOutputs={video:boolean;transcription:boolean};
export type TranscriptionState={outputs?:CaptureOutputs;transcription_interrupted?:boolean;video_interrupted?:boolean;capture:string;state:'capturing'|'stopped';started_ms:number;max_ms:number;reason?:string};
import {applyCaptionEvent,CAPTIONS_OFF,type CaptionEvent,type CaptionsState} from './captions.js';
export type {Caption,CaptionEvent,CaptionStatus,CaptionsState} from './captions.js';
import {RoomDataClient} from "./room-data.js";
export * from "./room-data.js";
import type { Device, types } from "mediasoup-client";
export class AuthorizationError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "AuthorizationError";
  }
}
export class JetbridgeError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "JetbridgeError";
  }
}
export type MediaHealthState = "checking" | "unknown" | "healthy" | "degraded" | "recovering" | "exhausted";
export type State = "idle" | "connected" | "joined" | "closed";
export type LayerDemand={producerId:string;spatialLayer:number;temporalLayer:number};
/** Default per-receiver visible-camera budget. Pins and recorder scoped demand sit
 * on top of this; the gateway enforces its own configured limit and reports it on
 * join, so a room may allow a different budget than this default. */
export const DEFAULT_VISIBLE_CAMERA_LIMIT=16;
export type Source = "camera" | "mic" | "screen";
export interface RemotePublication {readonly id:string;readonly kind:'audio'|'video';readonly connection?:string;readonly source?:Source;}
/** Server-chosen shared stage (decision 0012): ordered camera members plus the
 * effective spotlight, versioned and epoch-gated. Undefined before join. */
export type SharedStageState={readonly active:boolean;readonly version:number;readonly epoch:number;readonly members:readonly string[];readonly spotlight:string|null;};
// Public closure codes are stable across gateway wire method names.
const closureCodes: Record<string,string> = {
  remove_participant: 'removed', ban_subject: 'banned', end_room: 'room_ended', end_session: 'session_ended',
  grant_expired: 'authority_expired', lease_expired: 'authority_expired',
  authority_expired: 'authority_expired', attachment_replaced: 'attachment_replaced',
  replacement_unavailable: 'replacement_unavailable',
};
const authCodes = new Set([
  "invalid_grant",
  "invalid_credentials",
  "grant_expired",
  "scope_mismatch",
  "grant_replayed",
  "not_joined",
  "identity_in_use",
  "action_denied",
  "authority_expired",
  "replacement_unavailable",
  "subject_banned",
  "room_ended",
  "session_ended",
  "session_required",
]);
function sourceCounters(rows:any[],type:string){
  const reports=rows.filter(r=>r.type===type&&!r.isRemote);
  const result:Record<string,number|undefined>={};
  for(const field of ['packetsSent','bytesSent','packetsReceived','bytesReceived','framesEncoded','framesDecoded','totalAudioEnergy']){
    const values=reports.map(r=>r[field]).filter((v):v is number=>typeof v==='number'&&Number.isFinite(v));
    result[field]=values.length?values.reduce((a,b)=>a+b,0):undefined;
  }
  return result;
}
/** Immutable authority selected by the trusted backend, independent of placement. */
export type SessionIdentity = Readonly<{session:string;incarnation:number}>;
export type JoinGrant = Readonly<{token:string;project:string;room:string;lobbyProtocol?:1}> & SessionIdentity;
export type ChatMessage=Readonly<{id:string;connection:string;subject:string;time:number;text:string}>;
export type RaisedHand=Readonly<{subject:string;endpoint:string;connection:string;time:number;order:number}>;
export type ReactionEmoji='👍'|'👏'|'❤️'|'😂'|'🎉';
export type Reaction=Readonly<{connection:string;subject:string;emoji:ReactionEmoji;time:number;expiresAt:number}>;
export type Poll=Readonly<{id:string;question:string;options:readonly string[];tallies:readonly number[];subject:string;connection:string;time:number;closed:boolean}>;
export type DailyState=Readonly<{polls?:readonly Poll[];pinned?:ChatMessage|null;messages:readonly ChatMessage[];hands:readonly RaisedHand[];reactions:readonly Reaction[]}>;
export const REACTION_EMOJI:readonly ReactionEmoji[]=Object.freeze(['👍','👏','❤️','😂','🎉']);
export type ParticipantRole='host'|'cohost'|'member'|'guest';
export type LobbyEntry=Readonly<{id:string;revision:string;connection:string;subject:string;name:string;role:ParticipantRole}>;
export type AdmissionState=Readonly<{status:'waiting'|'admitted'|'denied';role:ParticipantRole;expires_at?:number}>;
export type LobbyState=Readonly<{role:ParticipantRole;waiting:readonly LobbyEntry[]}>;
export type LocalInput = "camera" | "mic";
/** App owns its processing graph; SDK owns the returned track and calls dispose. */
export interface ProcessorContext {readonly onError:(cause:unknown)=>void;}
export type MediaProcessor = (raw: MediaStreamTrack, context:ProcessorContext) => {track: MediaStreamTrack; dispose?: () => void} | Promise<{track: MediaStreamTrack; dispose?: () => void}>;
export interface ProcessorError {readonly code:"processor_failed"; readonly source:LocalInput; readonly cause:unknown;}
export interface DeviceStorage {
  get(source: "mic" | "camera"): string | undefined | Promise<string | undefined>;
  set(source: "mic" | "camera", deviceId: string): void | Promise<void>;
}
export class Call {
  transcription?:TranscriptionState;
  onTranscription?: (state:TranscriptionState|undefined)=>void;
  toggleTranscription(enabled:boolean):Promise<TranscriptionState|undefined>{
    return this.request('toggleTranscription',{enabled});
  }
  toggleCapture(enabled:boolean,outputs?:CaptureOutputs):Promise<TranscriptionState|undefined>{
    return this.request('toggleCapture',{enabled,outputs},15000);
  }
  private receiveTranscription(state:TranscriptionState|undefined){
    this.transcription=state;
    this.onTranscription?.(state);
  }
  captions:CaptionsState=CAPTIONS_OFF;
  onCaption?: (event:CaptionEvent)=>void;
  onCaptions?: (state:CaptionsState)=>void;
  toggleCaptions(enabled:boolean):Promise<{enabled:boolean}>{return this.request('toggleCaptions',{enabled});}
  private receiveCaption(event:CaptionEvent){
    const state=applyCaptionEvent(this.captions,event);
    if(state===this.captions)return;
    this.captions=state;
    this.onCaptions?.(state);
    this.onCaption?.(event);
  }
  readonly roomData=new RoomDataClient((method,data)=>this.request(method,data));
  onLobbyChanged?:()=>void;
  admission?:AdmissionState;
  onAdmission?:(state:AdmissionState)=>void;
  private updateAdmission(state:AdmissionState){this.admission=Object.freeze({...state});this.onAdmission?.(this.admission);}
  async lobbySnapshot():Promise<LobbyState>{const state=await this.request('lobbySnapshot');return Object.freeze({...state,waiting:Object.freeze(state.waiting.map((e:LobbyEntry)=>Object.freeze({...e})))});}
  decideLobby(decision:'admit'|'deny',entries:readonly LobbyEntry[]){return this.request('decideLobby',{decision,entries:entries.map(e=>({id:e.id,revision:e.revision})),operation_id:crypto.randomUUID()});}
  moderateParticipant(subject:string,kind:'remove_participant'|'ban_subject'){return this.request('moderateParticipant',{subject,kind,operation_id:crypto.randomUUID()});}
  async admitAll(){return this.decideLobby('admit',(await this.lobbySnapshot()).waiting);}
  setRole(subject:string,role:'member'|'cohost'){return this.request('setRole',{subject,role,operation_id:crypto.randomUUID()});}

  daily:DailyState=Object.freeze({messages:[],hands:[],reactions:[],polls:[],pinned:null});
  onDaily?: (state:DailyState)=>void;
  private reactionTimer?:ReturnType<typeof setTimeout>;
  private updateDaily(patch:Partial<DailyState>){
    this.daily=Object.freeze({...this.daily,...Object.fromEntries(Object.entries(patch).map(([k,v])=>[k,Array.isArray(v)?Object.freeze(v.map((row:any)=>Object.freeze({...row,...row.options?{options:Object.freeze([...row.options]),tallies:Object.freeze([...row.tallies])}:{}}))):v?Object.freeze({...v}):v]))});
    this.onDaily?.(this.daily);
  }
  createPoll(question:string,options:readonly string[]):Promise<Poll>{return this.request('createPoll',{question,options});}
  votePoll(poll:string,option:number):Promise<Poll>{return this.request('votePoll',{poll,option});}
  closePoll(poll:string):Promise<Poll>{return this.request('closePoll',{poll});}
  pinChat(message:string|null):Promise<ChatMessage|null>{return this.request('pinChat',{message});}
  sendChat(text:string):Promise<ChatMessage>{return this.request('sendChat',{text});}
  setHand(raised:boolean,connection?:string):Promise<readonly RaisedHand[]>{return this.request('setHand',{raised,...connection?{connection}:{}});}
  react(emoji:ReactionEmoji):Promise<Reaction>{return this.request('react',{emoji});}
  private receiveReaction(reaction:Reaction){
    clearTimeout(this.reactionTimer);
    this.updateDaily({reactions:[...this.daily.reactions.filter(r=>r.connection!==reaction.connection&&r.expiresAt>Date.now()),reaction]});
    const expire=()=>{const reactions=this.daily.reactions.filter(r=>r.expiresAt>Date.now());this.updateDaily({reactions});if(reactions.length)this.reactionTimer=setTimeout(expire,Math.max(1,Math.min(...reactions.map(r=>r.expiresAt))-Date.now()));};
    this.reactionTimer=setTimeout(expire,Math.max(1,Math.min(...this.daily.reactions.map(r=>r.expiresAt))-Date.now()));
  }
  constructor(private readonly options: {
    deviceStorage?: DeviceStorage;
    iceTransportPolicy?: "all" | "relay";
    turnTransport?: "udp" | "tcp" | "tls";
    recovery?: {
      freshGrant: (reason: "reconnect" | "renew") => Promise<JoinGrant>;
      /** Explicit consent to reacquire mic/camera after signaling loss. Screen is never recaptured. */
      recapture?: boolean;
    };
  } = {}) {}
  onRecoveryChange?: (state: "recovering" | "media_pending" | "exhausted" | "authority_required") => void;
  private authorityRoute?: Readonly<{project:string;room:string;session?:string;incarnation?:number}>;
  private validateRecoveryGrant(grant:{project:string;room:string;session?:string;incarnation?:number}) {
    if (!this.authorityRoute || grant.project !== this.authorityRoute.project || grant.room !== this.authorityRoute.room || grant.session !== this.authorityRoute.session || grant.incarnation !== this.authorityRoute.incarnation)
      throw new AuthorizationError("scope_mismatch", "Fresh authorization must target the active session incarnation");
  }
  onLocalTracks?: (tracks:Readonly<Partial<Record<Source,MediaStreamTrack>>>)=>void;
  localTracks():Readonly<Partial<Record<Source,MediaStreamTrack>>> {
    return Object.freeze({...Object.fromEntries(this.previews),...Object.fromEntries([...this.publications].filter(([,p])=>p.track?.readyState==='live').map(([source,p])=>[source,p.track!]))});
  }
  onProcessorError?: (event:ProcessorError)=>void;
  private processors=new Map<LocalInput,MediaProcessor>();
  private processing=new Map<LocalInput,{raw:MediaStreamTrack;track:MediaStreamTrack;dispose?:()=>void}>();
  private disposeProcessor(source:LocalInput,graph:{dispose?:()=>void}) {
    try{graph.dispose?.();}catch(cause){this.onProcessorError?.({code:'processor_failed',source,cause});}
  }
  private releaseProcessing(source:LocalInput, stopRaw=true) {
    const old=this.processing.get(source);this.processing.delete(source);
    if(!old)return;
    this.disposeProcessor(source,old);
    if(old.track!==old.raw)old.track.stop();if(stopRaw)old.raw.stop();
  }
  private async processInput(source:LocalInput,raw:MediaStreamTrack,current:()=>boolean=()=>true) {
    const existing=this.processing.get(source);
    if(existing && (existing.track===raw || existing.raw===raw))return existing.track;
    const processor=this.processors.get(source),generation=this.generation;
    if(!processor)return raw;
    try{
      let committed=false,failed=false,failure:unknown;
      let output:{track:MediaStreamTrack;dispose?:()=>void};
      const onError=(cause:unknown)=>{
        if(!committed){failed=true;failure=cause;return;}
        if(this.processing.get(source)?.track!==output.track || raw.readyState!=='live')return;
        this.onProcessorError?.({code:'processor_failed',source,cause});
        void this.setProcessor(source,undefined).catch(error=>this.reportError(error));
      };
      output=await processor(raw,{onError});
      if(failed){if(output.track!==raw)output.track.stop();this.disposeProcessor(source,output);throw failure;}
      if(output.track.kind!==raw.kind || output.track.readyState!=='live'){
        if(output.track!==raw)output.track.stop();this.disposeProcessor(source,output);throw new Error('Processor must return a live track of the same kind');
      }
      if(generation!==this.generation || !current() || raw.readyState!=='live'){if(output.track!==raw)output.track.stop();this.disposeProcessor(source,output);raw.stop();throw new JetbridgeError('obsolete_capture','Processing cancelled');}
      this.processing.set(source,{raw,...output});
      committed=true;
      output.track.addEventListener('ended',()=>onError(new Error('Processor output ended')),{once:true});
      return output.track;
    }catch(cause){if(cause instanceof JetbridgeError && cause.code==='obsolete_capture')throw cause;this.onProcessorError?.({code:'processor_failed',source,cause});this.processing.set(source,{raw,track:raw});return raw;}
  }
  /** Replace the sender track in place. The raw capture remains live for detach. */
  setProcessor(source:LocalInput,processor:MediaProcessor|undefined):Promise<void> {
    const previous=this.sourceTails.get(source)??Promise.resolve();
    const work=previous.catch(()=>{}).then(async()=>{
      const generation=this.generation;
      const producer=this.publications.get(source),preview=this.previews.get(source);
      const old=this.processing.get(source),raw=old?.raw??producer?.track??preview;
      if(processor)this.processors.set(source,processor);else this.processors.delete(source);
      if(!raw)return;
      // Keep the previous graph until sender replacement has succeeded.
      this.processing.delete(source);
      const track=processor?await this.processInput(source,raw,()=>generation===this.generation && (producer?this.publications.get(source)===producer:this.previews.get(source)===preview)):raw;
      const candidate=this.processing.get(source);
      if(generation!==this.generation || (producer && this.publications.get(source)!==producer) || (!producer && this.previews.get(source)!==preview)){
        this.releaseProcessing(source,false);if(old && generation===this.generation)this.processing.set(source,old);throw new JetbridgeError('obsolete_capture','Processor activation cancelled');
      }
      try{if(producer)await producer.replaceTrack({track});else this.previews.set(source,track);}
      catch(error){this.releaseProcessing(source,false);if(old)this.processing.set(source,old);throw error;}
      if(old){this.disposeProcessor(source,old);if(old.track!==raw && old.track!==track)old.track.stop();}
      if(!candidate)this.processing.delete(source);
      this.emitLocalTracks();
    });
    this.sourceTails.set(source,work);
    return work.finally(()=>{if(this.sourceTails.get(source)===work)this.sourceTails.delete(source);});
  }
  private previews = new Map<"mic" | "camera", MediaStreamTrack>();
  private previewIntents = new Map<"mic" | "camera", symbol>();
  devices() { return navigator.mediaDevices.enumerateDevices(); }
  /** Own capture outside a call. Publishing transfers this exact track. */
  async preview(source: "mic" | "camera", deviceId?: string): Promise<MediaStreamTrack> {
    if (this.state !== 'idle' && this.state !== 'closed') throw new JetbridgeError('invalid_state','Preview requires an idle call');
    const intent=Symbol(source);this.previewIntents.set(source,intent);
    const remembered=deviceId ?? await this.options.deviceStorage?.get(source);
    const devices=await this.devices();
    const selected=remembered && devices.some(d=>d.deviceId===remembered && d.kind===(source==='mic'?'audioinput':'videoinput')) ? remembered : '';
    const stream=await navigator.mediaDevices.getUserMedia({audio:source==='mic'?(selected?{deviceId:{exact:selected}}:true):false,video:source==='camera'?(selected?{deviceId:{exact:selected}}:true):false});
    const track=stream.getTracks()[0];
    if(this.previewIntents.get(source)!==intent || (this.state!=='idle'&&this.state!=='closed')){
      stream.getTracks().forEach(t=>t.stop());throw new JetbridgeError('obsolete_capture','Preview cancelled');
    }
    const old=this.previews.get(source),oldProcessing=this.processing.get(source);const output=await this.processInput(source,track,()=>this.previewIntents.get(source)===intent);
    if(this.previewIntents.get(source)!==intent){this.releaseProcessing(source);track.stop();throw new JetbridgeError('obsolete_capture','Preview cancelled');}
    this.previews.set(source,output);if(oldProcessing){this.disposeProcessor(source,oldProcessing);if(oldProcessing.raw!==track)oldProcessing.raw.stop();}old?.stop();
    this.emitLocalTracks();
    await this.options.deviceStorage?.set(source,track.getSettings().deviceId ?? '');
    return this.previews.get(source)!;
  }
  releasePreview() {
    this.previewIntents.clear();for(const [source,track] of this.previews){this.releaseProcessing(source);track.stop();}this.previews.clear();this.emitLocalTracks();
  }
  private stopUnownedTrack(track?: MediaStreamTrack | null) {
    if(track?.readyState==='live' && ![...this.retained.values()].includes(track) && ![...this.previews.values()].includes(track) &&
      ![...this.publications.values()].some(p=>p.track===track))track.stop();
  }
  private emitLocalTracks(){this.onLocalTracks?.(this.localTracks());}
  onMediaHealth?: (health:ReturnType<Call['mediaHealth']>)=>void;
  private rosterCursor=0;
  private rosterMembers=new Map<string,import("./session.js").Participant>();
  private rosterSync?:Promise<void>;
  private rosterDirty=false;
  private lastRosterSyncAt=0;
  private rosterSummaryTimer?:ReturnType<typeof setTimeout>;
  /** Latest member count reported by the gateway (large-room summaries or resync). */
  rosterCount=0;
  /** Page the reconciled roster without copying it into UI state on each change. */
  async *participants():AsyncGenerator<import("./session.js").Participant[]> {
    const generation=this.generation;
    // A known cursor gap may leave the local set between a delayed departure
    // and its replacement. An explicit page read must reconcile that gap first.
    if(this.state==='joined'&&(this.rosterSync||this.rosterSummaryTimer||this.rosterDirty)){
      clearTimeout(this.rosterSummaryTimer);this.rosterSummaryTimer=undefined;
      await (this.rosterSync??this.syncRoster());
    }
    if(generation!==this.generation)return;
    const members=[...this.rosterMembers.values()];
    for(let offset=0;offset<members.length;offset+=64)yield members.slice(offset,offset+64);
  }
  onParticipantDelta?: (change:{cursor:number;participant?:import("./session.js").Participant;removed?:string;reset?:boolean})=>void;
  /** Shared stage most recently reported by the joined gateway (undefined before join). */
  sharedStage?: SharedStageState;
  onSharedStage?: (stage:SharedStageState|undefined)=>void;
  /** Apply a versioned epoch-gated stage update; stale updates are ignored. */
  applySharedStage(data:any):void{
    if(!data||typeof data.version!=='number'||typeof data.epoch!=='number')return;
    const cur=this.sharedStage;
    if(cur&&(data.epoch<cur.epoch||(data.epoch===cur.epoch&&data.version<=cur.version)))return;
    this.sharedStage=Object.freeze({active:!!data.active,version:data.version,epoch:data.epoch,members:Object.freeze([...(data.members??[])]),spotlight:data.spotlight??null});
    this.onSharedStage?.(this.sharedStage);
  }
  /** Seed the member count from admission; walk the roster now only when it
   * fits on one page. Larger rooms track the count plus summary recents and
   * converge with one walk once summaries go quiet, so a join storm does
   * not pay a full page walk inside every 3 s join budget. */
  private trackRosterSize(joined:any):Promise<void>|void{
    const count=joined.memberCount;
    if(typeof count==='number'&&Number.isSafeInteger(count)&&count>=0)this.rosterCount=count;
    if(joined.rosterProtocol&&(typeof count!=='number'||count<=64))return this.syncRoster();
    if(joined.rosterProtocol){this.rosterDirty=true;this.kickRosterSync();return;}
    this.onParticipants?.(joined.participants??[]);
  }
  private lastParticipantsEmitAt=0;
  private participantsEmitTimer?:ReturnType<typeof setTimeout>;
  /** Coalesce rapid full-roster emissions: a storm applying hundreds of
   * deltas per second must not rebuild and fan out the member array per
   * delta. Single deltas still emit promptly; bursts share one trailing
   * emission. Incremental consumers use onParticipantDelta. */
  private emitParticipants(){
    const now=Date.now();
    if(now-this.lastParticipantsEmitAt>=100){
      this.lastParticipantsEmitAt=now;
      if(this.participantsEmitTimer){clearTimeout(this.participantsEmitTimer);this.participantsEmitTimer=undefined;}
      this.onParticipants?.([...this.rosterMembers.values()]);
      return;
    }
    if(this.participantsEmitTimer)return;
    this.participantsEmitTimer=setTimeout(()=>{
      this.participantsEmitTimer=undefined;
      this.lastParticipantsEmitAt=Date.now();
      this.onParticipants?.([...this.rosterMembers.values()]);
    },100);
  }
  private applyRosterDelta(d:any):boolean{
    if(!d||typeof d.cursor!=='number')return true;
    if(d.cursor<=this.rosterCursor)return true;
    if(d.cursor!==this.rosterCursor+1)return false;
    if(d.removed)this.rosterMembers.delete(d.removed);
    else if(d.participant)this.rosterMembers.set(d.participant.connection,{...d.participant,local:d.participant.connection===this.localConnection});
    this.rosterCursor=d.cursor;this.emitParticipants();
    this.onParticipantDelta?.({...d,participant:d.participant?this.rosterMembers.get(d.participant.connection):undefined});
    return true;
  }
  /** Quiescence-gated resync: summaries re-arm a 1 s quiet timer and the
   * sync runs only after summaries stop arriving. A join storm would
   * otherwise turn every viewer into a continuous page pump (each sync
   * marks the roster dirty again). Recent deltas still apply eagerly, so
   * the local set tracks the storm approximately and converges fully
   * once it subsides. */
  private kickRosterSync(){
    if(this.rosterSync){this.rosterDirty=true;return;}
    if(this.rosterSummaryTimer)clearTimeout(this.rosterSummaryTimer);
    this.rosterSummaryTimer=setTimeout(()=>{this.rosterSummaryTimer=undefined;this.lastRosterSyncAt=Date.now();void this.syncRoster().catch(e=>this.reportError(e));},1000);
  }
  private syncRoster():Promise<void> {
    this.rosterDirty=true;
    if(this.rosterSync)return this.rosterSync;
    const generation=this.generation;
    const work=(async()=>{
      let members=new Map<string,import("./session.js").Participant>();
      let cursor=0,snapshotted=false;
      // Bounded convergence: at most one full snapshot per sync, then
      // delta-only catch-up. A join storm keeps marking the roster dirty;
      // re-walking the whole snapshot every time would turn every viewer
      // into an unbounded page pump. A fresh summary re-kicks if needed.
      for(let round=0;round<6;round++){
        this.rosterDirty=false;
        this.lastRosterSyncAt=Date.now();
        try{
          if(cursor===0||!snapshotted){
            members=new Map<string,import("./session.js").Participant>();
            let next:string|null=null;
            do {
              const page:any=await this.request("rosterSnapshot",next?{next}:{});
              for(const p of page.items)members.set(p.connection,p);
              next=page.next;cursor=page.cursor;
            }while(next);
            snapshotted=true;
          }
          let more:boolean,guard=0;
          do {
            const page:any=await this.request("rosterDeltas",{cursor});
            for(const d of page.items)if(d.removed)members.delete(d.removed);else members.set(d.participant.connection,{...d.participant,local:d.participant.connection===this.localConnection});
            cursor=page.cursor;more=page.more;guard++;
          }while(more&&guard<8);
        }catch(e){
          // A cursor gap means the snapshot is stale: take a fresh one next round.
          if((e as any)?.code==='roster_reset'){cursor=0;snapshotted=false;continue;}
          throw e;
        }
        if(generation!==this.generation)return;
        this.rosterMembers=members;this.rosterCursor=cursor;this.rosterCount=members.size;
        this.onParticipants?.([...members.values()]);
        this.onParticipantDelta?.({cursor,reset:true});
        // Converged for now: a fresh summary re-kicks if the room moved on.
        return;
      }
    })();
    this.rosterSync=work;
    void work.finally(()=>{if(this.rosterSync===work)this.rosterSync=undefined;}).catch(()=>{});
    return work;
  }
  private localConnection?:string;
  private serverEvidence: any;
  private lastCloseReason?:string;
  private seenProducers = new Set<string>();
  private serverPackets = new Map<string,number>();
  private healthTimer?: ReturnType<typeof setTimeout>;
  private healthEpoch = 0;
  private healthPaths = new Map<string, {since:number; packets?:number; flat:number; moving:number; attempts:number; started?:boolean; confirmed?:boolean; maxAttempts?:number; reported?:boolean; reset?:boolean; counterOrigin?:string; expectedActivity?:"active"|"unknown"; state:MediaHealthState}>();
  private videoMeters = new Map<string,{video:HTMLVideoElement;canvas:HTMLCanvasElement;pixels?:Uint8ClampedArray}>();
  private transportRepairs = new Set<string>();
  private mediaIce: {iceServers:RTCIceServer[];iceTransportPolicy?:"all"|"relay"} = {iceServers:[]};
  private meters = new Map<string, {context:AudioContext; analyser:AnalyserNode; values:Float32Array<ArrayBuffer>}>();
  private statsReads = new WeakMap<object,Promise<any[]>>();
  private healthEvents: {at:number;activation:number;id:string;action:string}[] = [];
  private healthPhases: {at:number;endedAt:number;ms:number;activation:number;id:string;phase:string}[] = [];
  private layerSyncs = new Map<string,{spatial?:number;changedAt:number;revision:number;pending:boolean;timer?:ReturnType<typeof setTimeout>}>();
  private keyframeRequests = new Map<string,Promise<void>>();
  private requestVideoKeyFrame(consumer:types.Consumer):Promise<void> {
    const generation=this.generation;
    const current=()=>generation===this.generation&&this.state==='joined'&&!consumer.closed&&this.consumers.get(consumer.producerId)===consumer&&!this.policyPaused.has(consumer.producerId);
    if(!current())return Promise.reject(new JetbridgeError('obsolete_activation','Decoder ownership changed'));
    const existing=this.keyframeRequests.get(consumer.id);if(existing)return existing;
    const work=this.request('requestKeyFrame',{consumerId:consumer.id}).then(()=>{
      if(!current())throw new JetbridgeError('obsolete_activation','Decoder ownership changed');
    });
    this.keyframeRequests.set(consumer.id,work);
    void work.finally(()=>{if(this.keyframeRequests.get(consumer.id)===work)this.keyframeRequests.delete(consumer.id);}).catch(()=>{});
    return work;
  }
  private syncDecoderLayer(data:{producerId:string;consumerId:string;layers?:{spatialLayer:number}|null}) {
    const consumer=this.consumers.get(data.producerId);
    if(!consumer||consumer.closed||consumer.id!==data.consumerId||consumer.kind!=='video'||this.policyPaused.has(data.producerId))return;
    let sync=this.layerSyncs.get(consumer.id);
    if(!sync){sync={changedAt:0,revision:0,pending:false};this.layerSyncs.set(consumer.id,sync);}
    if(!data.layers){clearTimeout(sync.timer);sync.timer=undefined;sync.spatial=undefined;return;}
    if(sync.spatial===data.layers.spatialLayer)return;
    sync.spatial=data.layers.spatialLayer;sync.changedAt=Date.now();++sync.revision;
    if(sync.pending)return;
    const generation=this.generation,state=sync;
    // Let layer-switch feedback settle before requesting a fresh reference.
    // An early request can be acknowledged while the encoder continues deltas.
    // Each spatial change restarts this window; temporal-only updates do not.
    const owned=()=>generation===this.generation&&this.state==='joined'&&!consumer.closed&&this.consumers.get(data.producerId)===consumer&&!this.policyPaused.has(data.producerId)&&this.layerSyncs.get(consumer.id)===state&&state.spatial!==undefined;
    const schedule=()=>{
      clearTimeout(state.timer);
      state.timer=setTimeout(()=>{
        state.timer=undefined;if(!owned())return;
        const revision=state.revision;state.pending=true;
        void this.requestVideoKeyFrame(consumer).catch(()=>{/* health retains its bounded fallback */}).finally(()=>{
          state.pending=false;
          // A different spatial update during an in-flight request still earns
          // its own settled reference; keep at most one request in flight.
          if(owned()&&state.revision!==revision)schedule();
        });
      },Math.max(0,500-(Date.now()-state.changedAt)));
    };
    schedule();
  }
  private clearDecoderLayer(id:string) {
    clearTimeout(this.layerSyncs.get(id)?.timer);this.layerSyncs.delete(id);
    this.keyframeRequests.delete(id);
  }
  private recordHealthPhase(id:string,phase:string,at:number,activation:number) {
    const endedAt=Date.now();
    this.healthPhases.push({at,endedAt,ms:endedAt-at,activation,id,phase});
    if(this.healthPhases.length>160)this.healthPhases.shift();
  }
  private async measureHealthPhase<T>(id:string,phase:string,work:()=>Promise<T>):Promise<T> {
    const at=Date.now(),activation=this.generation;
    try{return await work();}
    finally{this.recordHealthPhase(id,phase,at,activation);}
  }
  /** Per-path evidence, independent of signaling join state. */
  mediaHealth() {return [...this.healthPaths].map(([id,p])=>({id,state:p.state,attempts:p.attempts,packets:p.packets,expectedActivity:p.expectedActivity}));}
  private recordHealth(id:string, action:string) {
    this.healthEvents.push({at:Date.now(),activation:this.generation,id,action});
    if(this.healthEvents.length>60)this.healthEvents.shift();
  }
  private async boundedStats(media: {getStats():Promise<RTCStatsReport>}): Promise<any[]> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pending=this.statsReads.get(media);
    if(!pending){
      pending=media.getStats().then(r=>[...r.values()]).catch(()=>[]);
      this.statsReads.set(media,pending);
      const read=pending;
      void pending.finally(()=>{if(this.statsReads.get(media)===read)this.statsReads.delete(media);});
    }
    try {
      const rows=await this.measureHealthPhase('id' in media?String(media.id):'native','native_stats',()=>Promise.race([pending!,new Promise<any[]>(resolve=>{timer=setTimeout(()=>resolve([]),1500);})]));
      for(const r of rows.filter(r=>['inbound-rtp','outbound-rtp','remote-inbound-rtp'].includes(r.type)).slice(0,4)){
        const values:Record<string,number>={};
        for(const key of ['packetsLost','packetsReceived','packetsSent','jitter','roundTripTime','freezeCount','totalFreezesDuration','framesDecoded','framesEncoded'])if(typeof r[key]==='number'&&Number.isFinite(r[key]))values[key]=r[key];
        this.reportMedia.push({at:Date.now(),kind:r.kind==='audio'?'audio':'video',values});
      }
      this.reportMedia=this.reportMedia.slice(-64);return rows;
    }
    catch {return [];}
    finally {clearTimeout(timer);}
  }
  private sourceActive(p:types.Producer): boolean {
    const track=p.track;
    if(!track || track.readyState!=="live" || !track.enabled || track.muted)return false;
    if(p.kind==="video"){
      // Compare captured pixels, independently of the encoder/RTP stats. A frame
      // timestamp alone advances on static sources and is not positive activity.
      let meter=this.videoMeters.get(p.id);
      if(!meter){
        const video=document.createElement("video"),canvas=document.createElement("canvas");
        video.muted=true;video.playsInline=true;video.srcObject=new MediaStream([track]);
        canvas.width=16;canvas.height=16;meter={video,canvas};this.videoMeters.set(p.id,meter);
        void video.play().catch(()=>{});return false;
      }
      if(meter.video.readyState<2)return false;
      try{
        const ctx=meter.canvas.getContext("2d",{willReadFrequently:true});if(!ctx)return false;
        ctx.drawImage(meter.video,0,0,16,16);
        const pixels=ctx.getImageData(0,0,16,16).data,old=meter.pixels;meter.pixels=pixels;
        return !!old && pixels.some((v,i)=>i%4!==3 && Math.abs(v-old[i])>12);
      }catch{return false;}
    }
    let meter=this.meters.get(p.id);
    if(!meter){
      const context=new AudioContext(),analyser=context.createAnalyser();
      context.createMediaStreamSource(new MediaStream([track])).connect(analyser);
      meter={context,analyser,values:new Float32Array(analyser.fftSize)};this.meters.set(p.id,meter);
    }
    if(meter.context.state!=="running"){void meter.context.resume().catch(()=>{});return false;}
    meter.analyser.getFloatTimeDomainData(meter.values);
    return meter.values.reduce((sum,v)=>sum+v*v,0)/meter.values.length>0.00001;
  }
  private senderRepairs=new Map<types.Producer,{done:Promise<void>;renewed:boolean}>();
  private startHealth() {
    clearTimeout(this.healthTimer);
    const epoch=++this.healthEpoch, generation=this.generation;
    const tick=async()=>{
      if(epoch!==this.healthEpoch || generation!==this.generation || this.state!=="joined")return;
      const started=performance.now();
      try {await this.measureHealthPhase('health','sample',()=>this.sampleHealth(generation));} catch { /* unavailable is unknown */ }
      if(epoch===this.healthEpoch && generation===this.generation)this.onMediaHealth?.(this.mediaHealth());
      // The sample's native/signaling work belongs inside the cadence. Adding
      // another full interval stretches every confidence and escalation window.
      if(epoch===this.healthEpoch && generation===this.generation)this.healthTimer=setTimeout(tick,Math.max(0,500-(performance.now()-started)));
    };
    this.healthTimer=setTimeout(tick,500);
  }
  private async sampleHealth(generation:number) {
    if(typeof document!=="undefined" && document.visibilityState==="hidden"){for(const p of this.healthPaths.values()){p.flat=0;p.moving=0;p.packets=undefined;if(p.state!=="exhausted")p.state="unknown";}return;}
    // A snapshot may not delete Consumers announced while that read was pending.
    const inventoryConsumers=[...this.consumers];
    let evidence:any;
    try {evidence=await this.request("mediaEvidence",{detail:'health'});}catch{}
    if(generation!==this.generation)return;
    this.serverEvidence=evidence;
    for(const [source,p] of this.publications){
      // Exact SFU ingress is already the preferred source counter. A native
      // sender-stats fallback must not delay receive health when it is present.
      const ingress=sourceCounters(evidence?.producers.find((v:any)=>v.id===p.id)?.stats??[],"inbound-rtp").packetsReceived;
      const rows=typeof ingress==='number'?[]:await this.boundedStats(p);
      if(generation!==this.generation)return;
      const r=sourceCounters(rows,"outbound-rtp");
      const active=this.sourceActive(p);
      const path=this.observeHealth(p.id,typeof ingress==="number"?ingress:r?.packetsSent,active,typeof ingress==="number"?"ingress":"sender");
      // Preserve the initial three-second confidence window; confirmed
      // escalations need only two observations at the faster sample cadence.
      // After republish, a fresh flat RTP observation plus ongoing capture
      // confirms the earlier repairs failed; do not repeat their confidence wait.
      if(!path || path.flat<(path.confirmed?(path.attempts===3?1:2):6) || path.attempts>=4 || this.publications.get(source)!==p)continue;
      path.flat=0;path.state="recovering";path.confirmed=true;path.attempts++;
      this.recordHealth(p.id,["replace_track","restart_send_ice","republish","replace_send_transport"][path.attempts-1]);
      const track=p.track;
      if(!track)continue;
      if(path.attempts===1){
        let repaired!:()=>void;
        const repair={done:new Promise<void>(resolve=>{repaired=resolve;}),renewed:false};
        this.senderRepairs.set(p,repair);
        try {
          this.retained.set(source,track);
          await this.measureHealthPhase(p.id,'track_detach',()=>p.replaceTrack({track:null}));
          if(generation!==this.generation || this.publications.get(source)!==p || !this.desired.has(source)){
            if(![...this.retained.values()].includes(track)&&![...this.publications.values()].some(p=>p.track===track))track.stop();continue;
          }
          await this.measureHealthPhase(p.id,'track_attach',()=>p.replaceTrack({track}));
          if(repair.renewed && generation===this.generation && this.publications.get(source)===p && p.kind==='video' && p.rtpSender){
            // Renewal used to restore disabled encoders by republishing. Repair
            // only this faulty source and retain its exact receiver demand.
            const parameters=p.rtpSender.getParameters(),layer=this.senderDemand.get(p.id)?.layer??2;
            parameters.encodings.forEach((encoding,index)=>{encoding.active=index<=layer;});
            await p.rtpSender.setParameters(parameters);
          }
        } catch(error) {
          if(generation!==this.generation || this.publications.get(source)!==p){
            if(![...this.retained.values()].includes(track)&&![...this.publications.values()].some(p=>p.track===track))track.stop();
          }
          else if(!p.track)await p.replaceTrack({track});
          throw error;
        } finally {
          this.senderRepairs.delete(p);repaired();
          if(generation===this.generation && this.publications.get(source)===p && this.retained.get(source)===track)this.retained.delete(source);
        }
      }else if(path.attempts===2 && this.send){
        const send=this.send,iceParameters=await this.request("restartIce",{transportId:send.id});
        if(generation===this.generation && this.send===send)await this.measureHealthPhase(send.id,'restart_send_ice',()=>send.restartIce({iceParameters}));
      }else if(path.attempts===4){
        await this.measureHealthPhase(p.id,'replace_send_transport',()=>this.replaceMediaTransport("send",generation));
        const replacement=this.publications.get(source);
        if(replacement)this.healthPaths.set(replacement.id,{...path,packets:undefined,since:Date.now()});
        return;
      }else{
        this.retained.set(source,track);this.publications.delete(source);p.close();
        await this.request("closeProducer",{producerId:p.id});
        if(generation===this.generation && this.desired.has(source)){
          await this.measureHealthPhase(p.id,'republish',()=>this.publish(source));
          const replacement=this.publications.get(source);
          if(replacement)this.healthPaths.set(replacement.id,{...path,packets:undefined,since:Date.now()});
          // Republish retains the capture track. Preserve its independent
          // activity observer while resetting the new activation's RTP baseline.
          if(replacement?.track===track){
            const video=this.videoMeters.get(p.id);
            if(video){this.videoMeters.delete(p.id);this.videoMeters.set(replacement.id,video);}
            const audio=this.meters.get(p.id);
            if(audio){this.meters.delete(p.id);this.meters.set(replacement.id,audio);}
          }
        }
      }
    }
    if(evidence){
      // A transport snapshot reads the native connection once instead of once
      // per track. Receiver identities fence every counter in the shared report.
      const [videoRows,audioRows]=await Promise.all([
        this.recv?this.boundedStats(this.recv):[],
        this.recvAudio?this.boundedStats(this.recvAudio):[],
      ]);
      if(generation!==this.generation)return;
      for(const producer of evidence.producers){
        if(producer.connection===evidence.connection||this.policyPaused.has(producer.id))continue;
        if(producer.expected===false){const c=this.consumers.get(producer.id);if(c)this.healthPaths.delete(c.id);continue;}
        const packets=sourceCounters(producer.stats,"inbound-rtp").packetsReceived;
        const previous=this.serverPackets.get(producer.id);
        if(typeof packets==="number")this.serverPackets.set(producer.id,packets);
        if(!this.seenProducers.has(producer.id) && !this.tombstones.has(producer.id))this.subscribe(producer.id,producer.connection,producer.kind);
        const c=this.consumers.get(producer.id);
        if(!c)continue;
        const ssrcs=new Set(c.rtpParameters.encodings?.flatMap(e=>typeof e.ssrc==='number'?[e.ssrc]:[])??[]);
        const receiveRows=this.separateReceiveKinds && c.kind==='audio' ? audioRows : videoRows;
        const rows=receiveRows.length?receiveRows.filter(r=>r.type==='inbound-rtp' &&
          (ssrcs.has(r.ssrc)||r.trackIdentifier===c.track.id)):await this.boundedStats(c);
        if(generation!==this.generation)return;
        const r=rows.find(r=>r.type==="inbound-rtp");
        // Sparse DTX and static sources provide insufficient evidence of expected media.
        const eligible=!producer.paused && typeof packets==="number" && typeof previous==="number" && packets-previous>5;
        // A natively muted receiver plus positive exact-Producer ingress is
        // independent evidence of no delivery, even before its first RTP report.
        const paused=evidence.consumers.find((v:any)=>v.id===c.id)?.paused===true;
        const count=(c.kind==="video" ? r?.framesDecoded : r?.packetsReceived) ?? ((paused||c.track.muted)?0:undefined);
        const path=this.observeHealth(c.id,count,eligible);
        // A second recreation on the same failed video transport adds no repair.
        if(path)path.maxAttempts=c.kind==="video"?3:4;
        if(!path || path.flat<(path.confirmed?2:6) || path.attempts>=(path.maxAttempts??4) || this.consumers.get(producer.id)!==c)continue;
        path.flat=0;path.state="recovering";path.confirmed=true;path.attempts++;
        if(c.kind==="video" && path.attempts===1){
          this.recordHealth(c.id,"request_keyframe");
          await this.requestVideoKeyFrame(c);continue;
        }
        if(path.attempts===path.maxAttempts){
          this.recordHealth(c.id,"replace_recv_transport");
          await this.measureHealthPhase(c.id,'replace_recv_transport',()=>this.replaceMediaTransport(this.separateReceiveKinds && c.kind==='audio' ? 'recv-audio' : 'recv',generation));
          const replacement=this.consumers.get(producer.id);
          if(replacement)this.healthPaths.set(replacement.id,{...path,packets:undefined,since:Date.now()});
          return;
        }
        this.recordHealth(c.id,"recreate_consumer");
        this.consumers.delete(producer.id);c.close();this.onTrackClosed?.(producer.id);
        await this.request("closeConsumer",{consumerId:c.id});
        if(generation!==this.generation || this.tombstones.has(producer.id))continue;
        this.subscribe(producer.id,producer.connection,producer.kind);await this.subscriptions;
        const replacement=this.consumers.get(producer.id);
        if(replacement)this.healthPaths.set(replacement.id,{...path,packets:undefined,since:Date.now()});
      }
      const current=new Set([...this.publications.values(),...this.consumers.values()].map(p=>p.id));
      for(const id of this.healthPaths.keys())if(!current.has(id))this.healthPaths.delete(id);
      const known=new Set<string>(evidence.producers.map((p:any)=>p.id));
      for(const [id,c] of inventoryConsumers)if(!known.has(id)&&!this.policyPaused.has(id)&&this.consumers.get(id)===c){
        this.consumers.delete(id);c.close();this.onTrackClosed?.(id);
        await this.request("closeConsumer",{consumerId:c.id});
      }
      for(const id of this.serverPackets.keys())if(!known.has(id))this.serverPackets.delete(id);
      for(const id of this.seenProducers)if(!known.has(id))this.seenProducers.delete(id);
    }
    for(const [id,meter] of this.videoMeters)if(![...this.publications.values()].some(p=>p.id===id)){meter.video.pause();meter.video.srcObject=null;this.videoMeters.delete(id);}
    for(const [id,meter] of this.meters)if(![...this.publications.values()].some(p=>p.id===id)){void meter.context.close();this.meters.delete(id);}
  }
  private observeHealth(id:string, packets:number|undefined, eligible:boolean, counterOrigin="receiver") {
    let path=this.healthPaths.get(id);
    if(!path){path={since:Date.now(),flat:0,moving:0,attempts:0,state:"checking"};this.healthPaths.set(id,path);}
    // A positive counter proves this activation has started; subsequent stalls
    // need confidence, not a fresh initial-media startup grace.
    if(typeof packets==="number" && packets>0)path.started=true;
    // Sender egress and SFU ingress do not share a counter baseline.
    if(path.counterOrigin!==counterOrigin){path.counterOrigin=counterOrigin;path.packets=undefined;path.reset=false;path.flat=0;path.moving=0;}
    path.expectedActivity=eligible?"active":"unknown";
    if(typeof packets==="number" && typeof path.packets==="number" && packets<path.packets)path.reset=true;
    if(path.reset && typeof packets==="number" && typeof path.packets==="number" && packets>path.packets)path.reset=false;
    if(typeof packets!=="number" || path.packets===undefined || packets<path.packets || !eligible || path.reset){if(path.state!=="exhausted")path.state="unknown";path.flat=0;path.moving=0;path.packets=packets;return path;}
    if(packets>path.packets){path.flat=0;if(++path.moving>=3){path.state="healthy";path.confirmed=false;}}
    else if(path.started || path.attempts>0 || Date.now()-path.since>=3000){path.moving=0;path.flat++;path.state="degraded";}
    path.packets=packets;
    if(path.flat>=(path.confirmed?2:6) && path.attempts>=(path.maxAttempts??4)){
      path.state="exhausted";
      if(!path.reported){
        path.reported=true;
        this.recordHealth(id,"exhausted");this.reportError(new JetbridgeError("media_recovery_exhausted","Media recovery exhausted"));
      }
    }
    return path;
  }
  private recoveryEpoch = 0;
  private recovering = false;
  private signalingUrl?: string;
  private renewalTimer?: ReturnType<typeof setTimeout>;
  private renewing?: Promise<void>;
  private retained = new Map<Source, MediaStreamTrack>();
  private actions = new Set<string>();
  private desired = new Set<Source>();
  state: State = "idle";
  onPublications?: (publications:readonly RemotePublication[])=>void;
  onParticipants?: (participants: import("./session.js").Participant[]) => void;
  onTrack?: (track: MediaStreamTrack, producerId: string, connection?: string) => void;
  onTrackClosed?: (producerId: string) => void;
  onError?: (error: Error) => void;
  onStateChange?: (state: State) => void;
  private socket?: WebSocket;
  private device?: Device;
  private send?: types.Transport;
  private recv?: types.Transport;
  private recvAudio?: types.Transport;
  private separateReceiveKinds = false;

  private receiveTransport(kind: string | undefined) {
    return this.separateReceiveKinds && kind === 'audio' ? this.recvAudio : this.recv;
  }

  private receiveTransportRequest(direction: 'recv' | 'recv-audio' | 'send') {
    if (direction === 'send') return {direction};
    return {direction:'recv', ...(this.separateReceiveKinds ? {receiveKind:direction==='recv-audio'?'audio':'video'} : {})};
  }

  private mediaTransports() {
    return [this.send, this.recv, this.recvAudio];
  }
  private generation = 0;
  private tombstones = new Set<string>();
  private sequence = 0;
  private pending = new Map<
    number,
    {
      resolve: (v: any) => void;
      reject: (e: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  private sourceTails = new Map<Source, Promise<void>>();
  private announced=new Map<string,RemotePublication>();
  getPublications():readonly RemotePublication[]{return Object.freeze([...this.announced.values()]);}
  private registerPublications(rows:any[]){
    let changed=false;
    for(const p of rows){
      if(typeof p?.id!=='string'||this.tombstones.has(p.id)||(p.kind!=='audio'&&p.kind!=='video'))continue;
      const source:Source|undefined=['mic','camera','screen'].includes(p.source)?p.source:undefined;
      const connection=typeof p.connection==='string'?p.connection:undefined,old=this.announced.get(p.id);
      if(old&&old.kind===p.kind&&old.source===source&&old.connection===connection)continue;
      this.announced.set(p.id,Object.freeze({id:p.id,kind:p.kind,source,connection}));changed=true;
    }
    if(changed)this.onPublications?.(this.getPublications());
  }
  private queuePublication(p:{id:string;connection?:string;expected?:boolean}){
    if(this.tombstones.has(p.id)||(this.state==='joined'&&!this.actions.has('subscribe')))return;
    const selected=this.policySelection.has(p.id)?this.policySelection.get(p.id):p.expected!==false;
    if(!selected){this.policyPaused.add(p.id);this.buffered=this.buffered.filter(b=>b.id!==p.id);return;}
    this.policyPaused.delete(p.id);
    const kind=this.announced.get(p.id)?.kind;
    // Audio Selection can announce readiness before the publication arrives.
    // Wait for its kind before choosing a dedicated receive transport.
    if(this.separateReceiveKinds&&!kind)return;
    if(!this.receiveTransport(kind)||this.state!=='joined'){
      if(!this.buffered.some(b=>b.id===p.id))this.buffered.push({...p,expected:true});
    }else this.subscribe(p.id,p.connection,kind);
  }
  private publications = new Map<Source, types.Producer>();
  private sourceIntents = new Map<Source, symbol>();
  private publishing = new Map<Source, Promise<MediaStreamTrack>>();
  private senderDemand=new Map<string,{revision:number;layer:number}>();
  private senderDemandTail=Promise.resolve();
  private exhaustedSubscriptions=new Set<string>();
  private policySelection=new Map<string,boolean>();
  private policyPaused=new Set<string>();
  private demandRevision=0;
  private nextDemandRevision=0;
  private demandConfigured=false;
  private visibleDemand:LayerDemand[]=[];
  private pinnedDemand:LayerDemand[]=[];
  /** Visible-camera budget most recently reported by the joined gateway (default before join). */
  visibleCameraLimit=DEFAULT_VISIBLE_CAMERA_LIMIT;
  private consumers = new Map<string, types.Consumer>();
  private subscriptions = Promise.resolve();
  private buffered: { id: string; connection?: string; expected?:boolean }[] = [];
  private change(state: State) {
    this.state = state;
    this.reportStates.push({at:Date.now(),state});this.reportStates=this.reportStates.slice(-32);
    this.onStateChange?.(state);
  }
  async connect(url: string) {
    if (this.state !== "idle" && this.state !== "closed")
      throw new JetbridgeError(
        "invalid_state",
        "Leave before connecting again",
      );
    this.receiveCaption({type:'subscription',enabled:false});
    this.receiveTranscription(undefined);
    clearTimeout(this.reactionTimer);this.updateDaily({messages:[],hands:[],reactions:[],polls:[],pinned:null});
    this.sharedStage = undefined; this.visibleCameraLimit=DEFAULT_VISIBLE_CAMERA_LIMIT; this.onSharedStage?.(undefined);
    if(!this.recovering)this.authorityRoute=undefined;
    this.signalingUrl = url;
    const generation = ++this.generation;
    this.rosterSync=undefined;this.rosterCursor=0;this.rosterMembers.clear();this.rosterCount=0;this.lastRosterSyncAt=0;clearTimeout(this.rosterSummaryTimer);this.rosterSummaryTimer=undefined;clearTimeout(this.participantsEmitTimer);this.participantsEmitTimer=undefined;this.lastParticipantsEmitAt=0;
    const socket = new WebSocket(url);
    this.socket = socket;
    socket.onmessage = (e) => {
      if (this.socket !== socket) return;
      const m = JSON.parse(e.data);
      if (m.id !== undefined) {
        const p = this.pending.get(m.id);
        if (!p) return;
        clearTimeout(p.timer);
        this.pending.delete(m.id);
        if (m.error)
          p.reject(
            authCodes.has(m.error.code)
              ? new AuthorizationError(m.error.code, m.error.message)
              : new JetbridgeError(m.error.code, m.error.message),
          );
        else p.resolve(m.result);
      } else if(m.event==='producerDemand'){
        const d=m.data,old=this.senderDemand.get(d.producerId);
        if(!old||d.revision>old.revision){this.senderDemand.set(d.producerId,{revision:d.revision,layer:d.spatialLayer});this.applySenderDemand(d.producerId);}
      } else if(m.event==='receiverEvicted'){
        const id=m.data.producerId,c=this.consumers.get(id);if(c){this.healthPaths.delete(c.id);this.consumers.delete(id);if(c.kind==='audio')this.retireAudio(id,c);else c.close();this.onTrackClosed?.(id);}
      } else if(m.event==='receiverPolicy'){
        // The SFU gates RTP. Muting warm tracks avoids SDP renegotiation that
        // can reset unrelated Firefox receive reports and delay speaker reuse.
        const {producerId,selected,connection}=m.data;
        this.policySelection.set(producerId,selected);
        if(selected){this.policyPaused.delete(producerId);this.serverPackets.delete(producerId);const c=this.consumers.get(producerId);if(c){this.healthPaths.delete(c.id);c.track.enabled=true;}else {this.seenProducers.delete(producerId);this.queuePublication({id:producerId,connection,expected:true});}}
        else {this.policyPaused.add(producerId);this.buffered=this.buffered.filter(p=>p.id!==producerId);this.serverPackets.delete(producerId);const c=this.consumers.get(producerId);if(c){this.healthPaths.delete(c.id);if(c.kind==='audio')c.track.enabled=false;else {c.close();this.consumers.delete(producerId);this.onTrackClosed?.(producerId);}}}
      } else if (m.event === "producer") {
        this.registerPublications([m.data]);
        this.queuePublication(m.data);
      } else if(m.event==='lobbyChanged'){
        this.onLobbyChanged?.();
      } else if(m.event==='roleChanged'){
        if(this.admission)this.updateAdmission({...this.admission,role:m.data.role});
      } else if (m.event === "chat") {
        if(!this.daily.messages.some(row=>row.id===m.data.id))this.updateDaily({messages:[...this.daily.messages,m.data].slice(-100)});
      } else if (m.event === "transcription") {this.receiveTranscription(m.data);
      } else if (m.event === "caption") {this.receiveCaption(m.data);
      } else if (m.event === "roomDataChanged") {void this.roomData.sync().catch(e=>this.reportError(e));
      } else if (m.event === "dailyActivity") {this.updateDaily(m.data);
      } else if (m.event === "hands") {this.updateDaily({hands:m.data});
      } else if (m.event === "reaction") {this.receiveReaction(m.data);
      } else if (m.event === "sharedStage") {
        this.applySharedStage(m.data);
      } else if (m.event === "rosterDelta") {
        if(this.rosterSync){this.rosterDirty=true;return;}
        if(!this.applyRosterDelta(m.data))this.kickRosterSync();
      } else if (m.event === "rosterSummary") {
        const d=m.data??{};
        if(typeof d.count==='number'&&Number.isSafeInteger(d.count)&&d.count>=0)this.rosterCount=d.count;
        if(this.rosterSync){this.rosterDirty=true;return;}
        let gap=false;
        for(const r of (Array.isArray(d.recent)?d.recent:[]))if(!this.applyRosterDelta(r)){gap=true;break;}
        if(gap||(typeof d.cursor==='number'&&d.cursor>this.rosterCursor))this.kickRosterSync();
      } else if (m.event === "participants") {
        this.onParticipants?.(m.data);
      } else if(m.event==='consumerLayers'){
        this.syncDecoderLayer(m.data);
      } else if (m.event === "producerClosed") {
        this.closeRetiredAudio(m.data.id);
        this.tombstones.add(m.data.id);this.policySelection.delete(m.data.id);this.policyPaused.delete(m.data.id);
        if(this.announced.delete(m.data.id))this.onPublications?.(this.getPublications());
        this.buffered = this.buffered.filter(p => p.id !== m.data.id);
        this.consumers.get(m.data.id)?.close();
        this.consumers.delete(m.data.id);
        this.onTrackClosed?.(m.data.id);
      }
    };
    socket.onclose = (e) => {
      if (this.socket !== socket) return;
      this.lastCloseReason=closureCodes[e.reason]??"socket_closed";
      const sources = [...this.desired].filter(s => s !== "screen");
      const recover = !!this.options.recovery && !this.recovering &&
        (e.code !== 4003 || e.reason === "replacement_unavailable");
      this.dispose(e.code === 4003 ? new AuthorizationError(closureCodes[e.reason] ?? "authority_closed", e.reason) : undefined);
      if (recover) void this.recover(sources, e.reason === "replacement_unavailable");
      if (e.code === 4003 && !recover)
        this.reportError(
          new AuthorizationError(
            closureCodes[e.reason] ?? 'authority_closed',
            'Participant Connection closed: ' + (closureCodes[e.reason] ?? 'authority_closed'),
          ),
        );
    };
    try {
      await new Promise<void>((resolve, reject) => {
        socket.onopen = () => resolve();
        socket.onerror = () =>
          reject(
            new JetbridgeError(
              "connection_failed",
              "Signaling connection failed",
            ),
          );
        const timer = setTimeout(() => {
          socket.close();
          reject(
            new JetbridgeError(
              "connection_timeout",
              "Signaling connection timed out",
            ),
          );
        }, 10000);
        socket.addEventListener("open", () => clearTimeout(timer), {
          once: true,
        });
        socket.addEventListener("error", () => clearTimeout(timer), {
          once: true,
        });
      });
      if (this.socket !== socket || generation !== this.generation) throw new JetbridgeError("obsolete_activation", "Connection superseded");
      this.change("connected");
    } catch (e) {
      socket.close();
      if (this.socket === socket) this.dispose();
      throw e;
    }
  }
  private request(method: string, data: unknown = {},timeoutMs=10000): Promise<any> {
    if (this.socket?.readyState !== WebSocket.OPEN){
      const error=new JetbridgeError("not_connected", "Connect first");this.rememberReportError(error);return Promise.reject(error);
    }
    const id = ++this.sequence;
    return this.measureHealthPhase(String(id),`signal:${method}`,()=>new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new JetbridgeError("request_timeout", `${method} timed out`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject:(error:Error)=>{this.rememberReportError(error);reject(error);}, timer });
      this.socket!.send(JSON.stringify({ id, method, data }));
    }));
  }
  private applySenderDemand(id:string){
    const generation=this.generation;
    this.senderDemandTail=this.senderDemandTail.then(async()=>{
      const p=[...this.publications.values()].find(p=>p.id===id),d=this.senderDemand.get(id);
      if(generation!==this.generation||!p||!d||p.rtpParameters.encodings?.length!==3)return;
      try{await p.setMaxSpatialLayer(d.layer);}catch{try{await p.setMaxSpatialLayer(2);}catch{} }
    });
  }
  async setReceiverDemand(revision:number,selection:{visible:LayerDemand[];pins?:LayerDemand[]}){
    const generation=this.generation;
    if(Number.isSafeInteger(revision))this.nextDemandRevision=Math.max(this.nextDemandRevision,revision);
    const snapshot={visible:selection.visible.map(d=>({...d})),pins:(selection.pins??[]).map(d=>({...d}))};
    const result=await this.request('setReceiverDemand',{revision,...snapshot});
    if(generation!==this.generation)throw new JetbridgeError('obsolete_activation','Receiver demand superseded');
    if(revision===result.revision && revision>this.demandRevision){this.demandRevision=revision;this.demandConfigured=true;this.visibleDemand=snapshot.visible;this.pinnedDemand=snapshot.pins;}
    return result;
  }
  setPins(pins:LayerDemand[]){return this.setReceiverDemand(this.nextDemandRevision+1,{visible:this.visibleDemand,pins});}
  async join(options: JoinGrant & { initialReceiverDemand?:{revision:number;visible:LayerDemand[];pins?:LayerDemand[]} }) {
    options={...options};
    if (this.state !== "connected")
      throw new JetbridgeError("invalid_state", "Connect before joining");
    if(options.session !== undefined && (!options.session || !Number.isInteger(options.incarnation) || options.incarnation<1 || options.incarnation>2147483647))throw new AuthorizationError('scope_mismatch','Invalid session identity');
    if(this.recovering)this.validateRecoveryGrant(options);
    else this.authorityRoute=Object.freeze({project:options.project,room:options.room,session:options.session,incarnation:options.incarnation});
    const initial=options.initialReceiverDemand;
    const initialDemand=initial?{revision:initial.revision,visible:initial.visible.map(d=>({...d})),pins:(initial.pins??[]).map(d=>({...d}))}:undefined;
    const generation = this.generation;
    const check = () => {
      if (generation !== this.generation) throw new JetbridgeError("obsolete_activation", "Join superseded");
    };
    try {
      for(;options.lobbyProtocol===1;){
        check();
        try{this.updateAdmission(await this.request('enterLobby',options));}
        catch(error){if(error instanceof JetbridgeError && error.code==='lobby_denied')this.updateAdmission({status:'denied',role:this.admission?.role??'guest'});throw error;}
        if(this.admission?.status==='admitted')break;
        await new Promise(resolve=>setTimeout(resolve,250));
      }
      const deadline=performance.now()+3000;
      let joined:any,attempt=0;
      for(;;){
        check();
        try{joined=await this.request("join",{...options,...(initialDemand?{initialReceiverDemand:initialDemand}:{}),protocol:1,receiverDemandProtocol:1},Math.max(1,deadline-performance.now()));break;}
        catch(e){
          if(e instanceof JetbridgeError&&e.code==='request_timeout')throw new JetbridgeError('join_budget_exceeded','Room admission exceeded the 3 second join budget');
          if(!(e instanceof JetbridgeError)||e.code!=='room_busy')throw e;
          const remaining=deadline-performance.now();
          if(remaining<=0)throw new JetbridgeError('join_budget_exceeded','Room admission exceeded the 3 second join budget');
          await new Promise(r=>setTimeout(r,Math.min(remaining,Math.min(200,50*2**Math.min(attempt++,3))*(0.5+Math.random()*0.5))));
          if(performance.now()>=deadline)throw new JetbridgeError('join_budget_exceeded','Room admission exceeded the 3 second join budget');
        }
      }
      check();
      if(options.session !== undefined && (joined.session!==options.session || joined.incarnation!==options.incarnation))
        throw new AuthorizationError('scope_mismatch','Gateway selected a different session incarnation');
      if(joined.relayUnavailable===true && this.options.iceTransportPolicy==="relay" && joined.actions?.length!==0)
        throw new JetbridgeError("turn_unavailable","TURN authority unavailable");
      this.receiveTranscription(joined.transcription);
      this.updateDaily({...joined.daily,reactions:[]});
      this.roomData.reset();if(joined.actions?.includes("read_data"))await this.roomData.sync();
      if(joined.session)this.authorityRoute=Object.freeze({project:options.project,room:options.room,session:joined.session,incarnation:joined.incarnation});
      if(initialDemand&&joined.receiverDemandRevision===initialDemand.revision){
        this.demandConfigured=true;this.demandRevision=initialDemand.revision;this.nextDemandRevision=initialDemand.revision;
        this.visibleDemand=initialDemand.visible;this.pinnedDemand=initialDemand.pins;
      }
      let budgetTimer:ReturnType<typeof setTimeout>|undefined;
      try{
        await Promise.race([this.prepareMedia(joined,generation),new Promise<never>((_,reject)=>{budgetTimer=setTimeout(()=>reject(new JetbridgeError('join_budget_exceeded','Join preparation exceeded the 3 second budget')),Math.max(0,deadline-performance.now()));})]);
      }finally{clearTimeout(budgetTimer);}
      if(performance.now()>deadline)throw new JetbridgeError('join_budget_exceeded','Join exceeded the 3 second budget');
      this.scheduleRenewal(joined.expires_at);

    } catch (e) {
      if (generation === this.generation) { this.socket?.close(); this.dispose(); }
      throw e;
    }
  }
  private async prepareMedia(joined: any, generation: number) {
    const check = () => {
      if (generation !== this.generation) throw new JetbridgeError("obsolete_activation", "Media setup superseded");
    };
    check();this.registerPublications(joined.producers??[]);
    if(typeof joined.maxVisibleCameras==='number'&&Number.isSafeInteger(joined.maxVisibleCameras)&&joined.maxVisibleCameras>=1&&joined.maxVisibleCameras<=49)this.visibleCameraLimit=joined.maxVisibleCameras;
    this.applySharedStage(joined.sharedStage);
    this.actions = new Set(joined.actions ?? ["publish_audio","publish_video","publish_screen","subscribe"]);
    const ice = {iceServers:this.renewalIceServers(joined.iceServers??[]), iceTransportPolicy:this.options.iceTransportPolicy};
    this.mediaIce=ice;
    if(this.actions.size===0){
      this.localConnection=joined.connection;
      this.applySharedStage(joined.sharedStage);
      await this.trackRosterSize(joined);
      check();this.buffered=[];this.change('joined');return;
    }
      const device = await this.createMediaDevice();
      check();
      this.device = device;
      this.separateReceiveKinds = joined.separateReceiveKinds === true && device.handlerName === 'Firefox120';
      await this.device.load({ routerRtpCapabilities: joined.rtpCapabilities });
      check();
      if ([...this.actions].some(a => a.startsWith("publish_"))) {
        const sendOptions = await this.request("createTransport", {direction:"send"});
        check();
        this.send = this.device.createSendTransport({...sendOptions, ...ice});
      }
      if (this.actions.has("subscribe")) {
        const recvOptions = await this.request("createTransport", this.receiveTransportRequest("recv"));
        check();
        this.recv = this.device.createRecvTransport({...recvOptions, ...ice});
        if(this.separateReceiveKinds){
          const audioOptions = await this.request("createTransport", this.receiveTransportRequest("recv-audio"));
          check();
          this.recvAudio = this.device.createRecvTransport({...audioOptions, ...ice});
        }
      }
      for (const t of this.mediaTransports()){
        if(!t)continue;
        t.on('connectionstatechange',state=>this.recordHealthPhase(t.id,`${t.direction}:${state}`,Date.now(),generation));
        t.observer.on('close',()=>this.recordHealthPhase(t.id,`${t.direction}:closed`,Date.now(),generation));
        t.on("connect", ({ dtlsParameters }, ok, fail) => {
          if (generation !== this.generation) return fail(new Error("Obsolete transport"));
          this.request("connectTransport", {
            transportId: t.id,
            dtlsParameters,
          }).then(() => ok(), fail);
        });
      }
      const send = this.send;
      send?.on("produce", ({ kind, rtpParameters, appData }, ok, fail) => {
        if (generation !== this.generation) return fail(new Error("Obsolete transport"));
        this.request("produce", {
          transportId: send.id,
          kind,
          rtpParameters,source:appData.source,
        }).then(ok, fail);
      });
      this.localConnection=joined.connection;
      await this.trackRosterSize(joined);
      if(this.demandConfigured&&joined.receiverDemandRevision!==this.demandRevision)await this.setReceiverDemand(this.nextDemandRevision+1,{visible:this.visibleDemand,pins:this.pinnedDemand});
      check();this.change("joined");
      const startup=[...(joined.producers??[]),...this.buffered];this.buffered=[];
      for(const p of startup){
        if(this.demandConfigured&&this.announced.get(p.id)?.kind==='video'&&this.announced.get(p.id)?.source!=='screen'&&![...this.visibleDemand,...this.pinnedDemand].some(d=>d.producerId===p.id))continue;
        this.queuePublication(p);
      }
      await this.subscriptions;
      this.startHealth();
  }
  /** Replace only the exhausted direction; native close remains authority gated. */
  private async replaceMediaTransport(direction:"send"|"recv"|"recv-audio", generation:number) {
    if(generation!==this.generation || this.renewing)return;
    if(this.transportRepairs.has(direction))return;
    this.transportRepairs.add(direction);
    const old=direction==="send"?this.send:direction==="recv-audio"?this.recvAudio:this.recv;
    if(!old || !this.device)return;
    if(direction==="send"){
      for(const [source,p] of this.publications){if(p.track)this.retained.set(source,p.track);p.close();}
      this.publications.clear();this.send=undefined;
    }else{
      if(direction==='recv-audio')this.recvAudio=undefined;else this.recv=undefined;
      for(const [id,c] of this.consumers){
        if(this.separateReceiveKinds && (direction==='recv-audio')!==(c.kind==='audio'))continue;
        c.close();this.consumers.delete(id);this.onTrackClosed?.(id);
      }
      if(!this.separateReceiveKinds || direction==='recv-audio')this.closeRetiredAudio();
      for(const id of this.pendingSubscriptions.keys()){
        if(!this.separateReceiveKinds || (direction==='recv-audio')===(this.announced.get(id)?.kind==='audio'))this.pendingSubscriptions.delete(id);
      }
      if(!this.separateReceiveKinds)this.subscriptions=Promise.resolve();
    }
    old.close();await this.request("closeTransport",{transportId:old.id});
    if(generation!==this.generation)return;
    const options=await this.request("createTransport",this.receiveTransportRequest(direction));
    if(generation!==this.generation){await this.request("closeTransport",{transportId:options.id});return;}
    const t=direction==="send"?this.device.createSendTransport({...options,...this.mediaIce}):this.device.createRecvTransport({...options,...this.mediaIce});
    t.on('connectionstatechange',state=>this.recordHealthPhase(t.id,`${direction}:${state}`,Date.now(),generation));
    t.observer.on('close',()=>this.recordHealthPhase(t.id,`${direction}:closed`,Date.now(),generation));
    t.on("connect",({dtlsParameters},ok,fail)=>{
      if(generation!==this.generation)return fail(new Error("Obsolete transport"));
      this.request("connectTransport",{transportId:t.id,dtlsParameters}).then(ok,fail);
    });
    if(direction==="send"){
      this.send=t;
      t.on("produce",({kind,rtpParameters,appData},ok,fail)=>{
        if(generation!==this.generation)return fail(new Error("Obsolete transport"));
        this.request("produce",{transportId:t.id,kind,rtpParameters,source:appData.source}).then(ok,fail);
      });
      for(const source of [...this.retained.keys()])if(this.desired.has(source))await this.publish(source);
    }else{
      if(direction==='recv-audio')this.recvAudio=t;else this.recv=t;
      const evidence=await this.request("mediaEvidence",{detail:'health'});
      if(generation!==this.generation)return;
      for(const p of evidence.producers)if(p.connection!==evidence.connection&&!this.tombstones.has(p.id)&&this.receiveTransport(p.kind)===t)this.subscribe(p.id,p.connection,p.kind);
      await this.subscriptions;
    }
  }
  private scheduleRenewal(expires: number) {
    clearTimeout(this.renewalTimer);
    if (!this.options.recovery || !expires) return;
    const remaining = expires * 1000 - Date.now();
    this.renewalTimer = setTimeout(() => {
      void this.renew().catch(error => {
        if(this.state !== 'closed'){this.onRecoveryChange?.("authority_required"); this.reportError(error);}
      });
    }, Math.max(1, remaining - Math.min(30000, remaining / 2) - Math.random()*Math.min(15000,remaining/4)));
  }
  /** Consume fresh authority and refresh ICE in the existing media activation. */
  renew(): Promise<void> {
    if (this.renewing) return this.renewing;
    const work = this.renewAuthority();
    this.renewing = work;
    void work.finally(() => { if (this.renewing === work) this.renewing = undefined; }).catch(() => {});
    return work;
  }
  private async renewAuthority() {
    if (this.state !== "joined" || !this.options.recovery)
      throw new JetbridgeError("invalid_state", "Joined call and fresh-grant callback required");
    const generation = this.generation;
    let renewed: any;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const grant = await this.options.recovery.freshGrant("renew");
        if (generation !== this.generation) return;
        this.validateRecoveryGrant(grant);
        renewed = await this.request("renew", {token:grant.token});
        break;
      } catch (error) {
        if (generation !== this.generation) return;
        if (error instanceof AuthorizationError && error.code === 'scope_mismatch') {
          this.socket?.close(); this.dispose();
          this.onRecoveryChange?.('authority_required'); this.reportError(error);
        }
        if (error instanceof AuthorizationError || attempt === 1) throw error;
      }
    }
    if (generation !== this.generation) return;
    clearTimeout(this.renewalTimer);
    // Renewal keeps the media activation and its transport callbacks alive.
    // Pending input replacements retain the existing renewal cancellation rule;
    // pending first publication is still owned by its original capture intent.
    for (const source of this.publications.keys()) this.sourceIntents.delete(source);
    const subscribed=this.actions.has("subscribe");
    this.actions = new Set(renewed.actions);
    for (const source of [...this.desired]) {
      const action = source === "mic" ? "publish_audio" : source === "screen" ? "publish_screen" : "publish_video";
      if (this.actions.has(action) && (source !== "camera" || this.actions.has("publish_screen"))) continue;
      // The SFU has already closed the denied Producer before acknowledging.
      this.desired.delete(source);this.sourceIntents.delete(source);this.publishing.delete(source);
      const p=this.publications.get(source);this.publications.delete(source);p?.close();p?.track?.stop();
      this.retained.get(source)?.stop();this.retained.delete(source);
      if(source!=='screen')this.releaseProcessing(source);
    }
    if (!this.actions.has("subscribe")) {
      this.buffered=[];
      for(const [id,c] of this.consumers){c.close();this.onTrackClosed?.(id);}
      this.consumers.clear();this.closeRetiredAudio();
    }
    this.emitLocalTracks();
    const refreshIce=renewed.relayUnavailable!==true;
    if(refreshIce)this.mediaIce={...this.mediaIce,iceServers:this.renewalIceServers(renewed.iceServers??[])};
    try {
      const repairs=[...this.senderRepairs.values()].map(repair=>{repair.renewed=true;return repair.done;});
      const blockedSender=repairs.length>0;
      const refresh=this.mediaTransports().map(async (transport,index)=>{
        if(!refreshIce)return;
        if(index===0 && blockedSender)await Promise.all(repairs);
        if(generation!==this.generation)return;
        if(!transport || transport.closed)return;
        const previous=await this.relayState(transport);
        if(generation!==this.generation || transport.closed)return;
        await transport.updateIceServers({iceServers:this.mediaIce.iceServers});
        if(generation!==this.generation || transport.closed)return;
        const iceParameters=await this.request('restartIce',{transportId:transport.id});
        if(generation!==this.generation || transport.closed)return;
        await transport.restartIce({iceParameters});
        if(previous?.relay){
          // SDP completion precedes nomination. Keep media on the old path
          // until the fresh allocation is selected, rather than reporting a
          // completed credential rollover while still using an old allocation.
          const deadline=Date.now()+5000;
          while(generation===this.generation && !transport.closed){
            const current=await this.relayState(transport);
            if(current && (previous.ufrag&&current.ufrag?previous.ufrag!==current.ufrag:previous.id!==current.id))break;
            // Firefox reuses the stats ID for a new TURN/TCP or TLS allocation.
            // Its relay port still identifies the new allocation.
            if(previous.port && current?.port && previous.port!==current.port)break;
            if(Date.now()>=deadline)throw new JetbridgeError('ice_refresh_failed','Fresh relay path not selected');
            await new Promise(resolve=>setTimeout(resolve,20));
          }
        }
      });
      if(blockedSender){
        // A native track-detach repair may be awaiting completion on the send
        // queue. The fresh authority ACK must not wait for that source repair.
        // Keep its ICE update queued on the same transport and fence failures.
        void refresh[0].catch(error=>{if(generation===this.generation){this.socket?.close();this.dispose();this.reportError(error as Error);}});
        await Promise.all(refresh.slice(1));
      }else await Promise.all(refresh);
      if(generation!==this.generation)return;
      // A grant may add an entire direction that did not exist at admission.
      if(!this.send && [...this.actions].some(a=>a.startsWith('publish_'))) await this.addRenewedDirection('send',generation,renewed);
      if(!this.recv && this.actions.has('subscribe')) await this.addRenewedDirection('recv',generation,renewed);
      if(generation!==this.generation)return;
      if(!subscribed && this.actions.has('subscribe')){
        this.policySelection.clear();this.policyPaused.clear();this.exhaustedSubscriptions.clear();
        this.registerPublications(renewed.producers??[]);
        for(const p of renewed.producers??[])this.queuePublication(p);
        await this.subscriptions;
      }
      if(generation!==this.generation)return;
      this.scheduleRenewal(renewed.expires_at);
    } catch(error) {if(generation===this.generation){this.socket?.close();this.dispose();}throw error;}
  }
  private async relayState(transport:types.Transport):Promise<{id:string;ufrag?:string;port?:number;relay:boolean}|undefined>{
    const stats=await transport.getStats(),rows=[...stats.values()];
    const active=rows.find(row=>row.type==='transport'&&row.selectedCandidatePairId);
    const pair=active?stats.get(active.selectedCandidatePairId):rows.find(row=>row.type==='candidate-pair'&&row.selected===true)??rows.find(row=>row.type==='candidate-pair'&&row.nominated&&row.state==='succeeded');
    const local=pair&&stats.get(pair.localCandidateId);
    return local?{id:local.id,ufrag:local.usernameFragment,port:local.port,relay:local.candidateType==='relay'}:undefined;
  }
  private async createMediaDevice():Promise<Device>{
    const {Device}=await import('mediasoup-client');
    const device=new Device();
    if(device.handlerName!=='Firefox120')return device;
    const {Firefox120}=await import('mediasoup-client/handlers/Firefox120');
    const factory=Firefox120.createFactory();
    return new Device({handlerFactory:{...factory,factory:options=>{
      const handler=factory.factory(options);
      // mediasoup-client 3.18.8's Firefox120 handler unconditionally rejects
      // this method even on Firefox versions implementing setConfiguration.
      // Keep this pinned dependency adapter at the handler factory boundary.
      handler.updateIceServers=async iceServers=>{
        const pc=(handler as unknown as {_pc:RTCPeerConnection})._pc;
        pc.setConfiguration({...pc.getConfiguration(),iceServers});
      };
      return handler;
    }}});
  }
  private renewalIceServers(servers:RTCIceServer[]):RTCIceServer[]{
    return servers.map(server=>({...server,urls:(Array.isArray(server.urls)?server.urls:[server.urls]).filter(url=>{
      const protocol=this.options.turnTransport;
      return !protocol || (protocol==='tls'?url.startsWith('turns:'):url.startsWith('turn:')&&url.includes(`transport=${protocol}`));
    })})).filter(server=>server.urls.length);
  }
  private async addRenewedDirection(direction:"send"|"recv"|"recv-audio",generation:number,renewed:any){
    if(generation!==this.generation)return;
    // Permission expansion may add a previously unauthorized direction.
    if(!this.device){
      const device=await this.createMediaDevice();
      if(generation!==this.generation)return;
      this.device=device;
      this.separateReceiveKinds = renewed.separateReceiveKinds === true && device.handlerName === 'Firefox120';
      await this.device.load({routerRtpCapabilities:renewed.rtpCapabilities});
    }
    if(generation!==this.generation)return;
    const options=await this.request('createTransport',this.receiveTransportRequest(direction));
    if(generation!==this.generation){await this.request('closeTransport',{transportId:options.id});return;}
    const t=direction==='send'?this.device.createSendTransport({...options,...this.mediaIce}):this.device.createRecvTransport({...options,...this.mediaIce});
    t.on('connectionstatechange',state=>this.recordHealthPhase(t.id,`${direction}:${state}`,Date.now(),generation));
    t.observer.on('close',()=>this.recordHealthPhase(t.id,`${direction}:closed`,Date.now(),generation));
    t.on('connect',({dtlsParameters},ok,fail)=>{
      if(generation!==this.generation)return fail(new Error('Obsolete transport'));
      this.request('connectTransport',{transportId:t.id,dtlsParameters}).then(ok,fail);
    });
    if(direction==='send'){
      this.send=t;
      t.on('produce',({kind,rtpParameters,appData},ok,fail)=>{
        if(generation!==this.generation)return fail(new Error('Obsolete transport'));
        this.request('produce',{transportId:t.id,kind,rtpParameters,source:appData.source}).then(ok,fail);
      });
    }else if(direction==='recv-audio'){
      this.recvAudio=t;
    }else {
      this.recv=t;
      if(this.separateReceiveKinds && !this.recvAudio)await this.addRenewedDirection('recv-audio',generation,renewed);
      if(generation!==this.generation)return;
      this.seenProducers.clear();this.registerPublications(renewed.producers??[]);
      for(const p of renewed.producers??[])this.queuePublication(p);
      await this.subscriptions;
    }
  }

  /** Refresh ICE credentials on established transports without a new connection. */
  async restartIce() {
    if (this.state !== 'joined') throw new JetbridgeError('invalid_state','Join before restarting ICE');
    const results = await Promise.allSettled(this.mediaTransports().map(async transport => {
      if (!transport || transport.closed) return;
      const iceParameters = await this.request('restartIce',{transportId:transport.id});
      await transport.restartIce({iceParameters});
    }));
    const failure = results.find(r => r.status === "rejected");
    if (failure?.status === "rejected") throw failure.reason;
  }
  async selectedCandidates() {
    const result = [];
    let hasReceivePair = false;
    for (const transport of this.mediaTransports()) {
      if (!transport) continue;
      // Report one selected pair per direction. Use the audio receive pair
      // when the video receive transport has yet to nominate a pair.
      if (transport === this.recvAudio && hasReceivePair) continue;
      const stats = await transport.getStats();
      const rows = [...stats.values()];
      const transportStats = rows.find(row => row.type === "transport" && row.selectedCandidatePairId);
      const pair = transportStats ? stats.get(transportStats.selectedCandidatePairId) :
        rows.find(row => row.type === "candidate-pair" && row.selected === true) ??
        rows.find(row => row.type === "candidate-pair" && row.nominated && row.state === "succeeded");
      if (pair) {
        const local = stats.get(pair.localCandidateId), remote = stats.get(pair.remoteCandidateId);
        if (local && remote) {
          result.push({direction:transport.direction,local,remote});
          if (transport.direction === 'recv') hasReceivePair = true;
        }
      }
    }
    return result;
  }
  private retiredAudio=new Map<string,{producerId:string;consumer:types.Consumer;timer:ReturnType<typeof setTimeout>}>();
  private closeRetiredAudio(producerId?:string){
    for(const [id,entry] of this.retiredAudio)if(producerId===undefined||entry.producerId===producerId){clearTimeout(entry.timer);entry.consumer.close();this.retiredAudio.delete(id);}
  }
  private retireAudio(producerId:string,consumer:types.Consumer){
    // Native RTP is already fenced by the SFU. Detach the disabled old track
    // immediately, then finish the replacement before another receive SDP.
    consumer.track.enabled=false;
    const deadline=Date.now()+1500;
    const finish=()=>{
      if(this.retiredAudio.get(consumer.id)!==entry)return;
      clearTimeout(entry.timer);
      // Eviction can precede the replacement's policy frame. Give it the same
      // bounded grace as an already pending consume, and do not queue a stop
      // ahead of its receive SDP while that replacement is still progressing.
      if(Date.now()<deadline && [...this.pendingSubscriptions.keys()].some(id=>this.announced.get(id)?.kind==='audio')){
        entry.timer=setTimeout(finish,Math.min(25,deadline-Date.now()));return;
      }
      consumer.close();this.retiredAudio.delete(consumer.id);
    };
    const entry={producerId,consumer,timer:setTimeout(finish,1500)};
    this.retiredAudio.set(consumer.id,entry);
    void this.subscriptions.then(()=>{if(this.retiredAudio.get(consumer.id)===entry){clearTimeout(entry.timer);entry.timer=setTimeout(finish,Math.min(250,Math.max(0,deadline-Date.now())));}},finish);
  }
  private pendingSubscriptions=new Map<string,Promise<void>>();
  private subscribe(id: string, connection?: string, kind = this.announced.get(id)?.kind) {
    if(this.exhaustedSubscriptions.has(id)||this.pendingSubscriptions.has(id))return;
    this.seenProducers.add(id);
    const generation = this.generation, recv = this.receiveTransport(kind), device = this.device;
    const current = () => generation === this.generation && this.receiveTransport(kind) === recv &&
      this.state === "joined" && this.actions.has("subscribe") && !this.tombstones.has(id) && !this.policyPaused.has(id) && !this.exhaustedSubscriptions.has(id);
    const work=(async () => {
      if (!current() || this.consumers.has(id) || !recv || !device) return;
      for (let attempt = 0; attempt < 3 && current(); attempt++) {
        let consumer: types.Consumer | undefined;
        let serverId: string | undefined;
        try {
          const options = await this.request("consume", {
            transportId: recv.id, producerId: id, rtpCapabilities: device.rtpCapabilities,
          });
          serverId = options.id;
          if (!current()) return;
          consumer = await this.measureHealthPhase(options.id,'consume',()=>recv.consume(options));
          if (!current()) return;
          await this.request("resume", {consumerId: consumer.id});
          if (!current()) return;
          this.consumers.set(id, consumer);
          const committed=consumer;
          committed.observer.on('close',()=>this.clearDecoderLayer(committed.id));
          this.onTrack?.(consumer.track, id, connection);
          return;
        } catch (e) {
          if (!current()) return;
          if(e instanceof JetbridgeError && e.code==='policy_paused'){this.policyPaused.add(id);return;}
          const terminal = e instanceof AuthorizationError;
          if (terminal || attempt === 2) { this.exhaustedSubscriptions.add(id);this.reportError(e as Error); return; }
        } finally {
          if (!consumer || this.consumers.get(id) !== consumer) {
            consumer?.close();
            if (generation === this.generation && this.receiveTransport(kind)===recv) {
              try {
                await this.request("closeConsumer", serverId ? {consumerId:serverId} : {producerId:id});
              } catch (error) {
                if (generation === this.generation) {
                  this.socket?.close(); this.dispose(); this.reportError(error as Error);
                }
              }
            }
          }
        }
        await new Promise(resolve => setTimeout(resolve, 250 * (attempt + 1)));
      }
    })();
    this.pendingSubscriptions.set(id,work);
    void work.finally(()=>{if(this.pendingSubscriptions.get(id)===work)this.pendingSubscriptions.delete(id);}).catch(()=>{});
    // mediasoup-client coalesces concurrent consume calls into receive SDP
    // batches. Preserve the public join barrier without serial negotiations.
    this.subscriptions=Promise.all([this.subscriptions,work]).then(()=>{});
  }
  publish(source: Source, deviceId?: string): Promise<MediaStreamTrack> {
    const pending = this.publishing.get(source);
    if (pending) return pending;
    this.desired.add(source);
    const intent = Symbol(source);
    this.sourceIntents.set(source, intent);
    const work = this.capture(source, intent, deviceId);
    this.publishing.set(source, work);
    void work.finally(() => {
      if (this.publishing.get(source) === work) this.publishing.delete(source);
    }).catch(() => {});
    return work;
  }
  private async capture(source: Source, intent: symbol, deviceId?: string): Promise<MediaStreamTrack> {
    if (this.state !== "joined")
      throw new JetbridgeError("invalid_state", "Join before publishing");
    if (this.publications.has(source))
      return this.publications.get(source)!.track!;
    if (!this.send) throw new AuthorizationError("action_denied", "Publication is not authorized");
    const generation = this.generation, send = this.send;
    const current = () => generation === this.generation && this.state === "joined" &&
      this.sourceIntents.get(source) === intent && this.send === send;
    const retained = this.retained.get(source) ?? (source==='screen'?undefined:this.previews.get(source));
    // Keep the transfer owner until produce commits, including while waiting
    // for an obsolete replacement to release the source tail.
    const stream = retained ? new MediaStream([retained]) :
      source === "screen"
        ? await navigator.mediaDevices.getDisplayMedia({ video: {width:{ideal:1920},height:{ideal:1080},frameRate:{ideal:15,max:20}} })
        : await navigator.mediaDevices.getUserMedia({
            video: source === "camera" ? ({width:{ideal:1280},height:{ideal:720},frameRate:{ideal:30,max:30},...(deviceId?{deviceId:{exact:deviceId}}:{})}) : false,
            audio: source === "mic" ? (deviceId ? {deviceId:{exact:deviceId}} : true) : false,
          });
    const raw = stream.getTracks()[0];
    const track = source==='screen'?raw:await this.processInput(source,raw,current);
    if (!current()) {
      if(source!=='screen' && this.processing.get(source)?.track===track)this.releaseProcessing(source);
      stream.getTracks().forEach((t) => this.stopUnownedTrack(t));
      throw new JetbridgeError("invalid_state", "Call left during capture");
    }
    const previous = this.sourceTails.get(source) ?? Promise.resolve();
    let release!: () => void;
    const tail = new Promise<void>(resolve => { release = resolve; });
    this.sourceTails.set(source, tail);
    await previous;
    try {
      if (!current()) throw new JetbridgeError("obsolete_capture", "Publication superseded");
      const producer = await send.produce({ track, stopTracks:false,appData:{source},
        ...(source==='camera'?{encodings:[{scaleResolutionDownBy:4,maxBitrate:120000},{scaleResolutionDownBy:2,maxBitrate:500000},{scaleResolutionDownBy:1,maxBitrate:1800000}]}:{}),
      });
      if (!current()) {
        producer.close();
        if (generation === this.generation) await this.request("closeProducer", {producerId: producer.id});
        throw new JetbridgeError("obsolete_capture", "Publication superseded");
      }
      this.publications.set(source, producer);if(source!=='screen')this.previews.delete(source);if(this.retained.get(source)===track)this.retained.delete(source);this.applySenderDemand(producer.id);this.emitLocalTracks();
      producer.on("trackended", () => {
        if (this.publications.get(source) !== producer) return;
        void (source==='screen'?this.unpublish(source):this.replaceInput(source,'')).catch((e) => this.reportError(e));
      });
      return track;
    } catch (e) {
      if(current() && this.retained.get(source)===track)this.retained.delete(source);
      if(source!=='screen' && this.processing.get(source)?.track===track && this.previews.get(source)!==track && this.retained.get(source)!==track && !this.publications.has(source))this.releaseProcessing(source);
      stream.getTracks().forEach((t) => this.stopUnownedTrack(t));
      throw e;
    } finally {
      release();
      if (this.sourceTails.get(source) === tail) this.sourceTails.delete(source);
    }
  }
  /** Acquire first; replace the existing Producer track only after validation.
   * Latest input intent wins. Failed rollback retires the publication and retains
   * working capture for explicit republish; it never claims rollback succeeded. */
  async replaceInput(source: "mic" | "camera", deviceId: string): Promise<MediaStreamTrack> {
    const producer=this.publications.get(source);
    if(!producer)return this.publish(source,deviceId);
    const generation=this.generation,intent=Symbol(source);
    this.sourceIntents.set(source,intent);
    const current=()=>generation===this.generation && this.state==='joined' && this.publications.get(source)===producer && this.sourceIntents.get(source)===intent;
    const stream=await navigator.mediaDevices.getUserMedia({
      audio:source==='mic'?(deviceId?{deviceId:{exact:deviceId}}:true):false,
      video:source==='camera'?{...(deviceId?{deviceId:{exact:deviceId}}:{}),width:{ideal:1280},height:{ideal:720},frameRate:{ideal:30,max:30}}:false,
    });
    const raw=stream.getTracks().find(t=>t.kind===(source==='mic'?'audio':'video'));
    let track=raw;
    const previous=this.sourceTails.get(source)??Promise.resolve();
    let release!:()=>void;
    const tail=new Promise<void>(r=>{release=r;});this.sourceTails.set(source,tail);
    await previous;
    const old=producer.track,oldProcessing=this.processing.get(source);
    let candidate:typeof oldProcessing;
    try{
      if(!current())throw new JetbridgeError('obsolete_capture','Input replacement superseded');
      if(raw)track=await this.processInput(source,raw,current);candidate=this.processing.get(source);
      if(!current())throw new JetbridgeError('obsolete_capture','Input replacement superseded');
      if(!track||track.readyState!=='live')throw new JetbridgeError('invalid_capture','Replacement input is unavailable');
      await producer.replaceTrack({track});
      if(!current()){
        if(generation===this.generation && this.publications.get(source)===producer && old?.readyState==='live'){
          try {await producer.replaceTrack({track:old});}
          catch(rollbackError){
            // Native rollback failed: the candidate is still the Producer track.
            // Retire that publication visibly; retain working capture for an
            // explicit publish, rather than claiming it is still being sent.
            if(this.publications.get(source)===producer){
              this.publications.delete(source);this.desired.delete(source);
              if(old.readyState==='live'&&!this.retained.has(source))this.retained.set(source,old);
              producer.close();this.emitLocalTracks();
              this.reportError(rollbackError as Error);
              try {await this.request('closeProducer',{producerId:producer.id});}
              catch {this.socket?.close();this.dispose();}
            }
            throw rollbackError;
          }
        }
        else this.stopUnownedTrack(old);
        throw new JetbridgeError('obsolete_capture','Input replacement superseded');
      }
      const meter=this.videoMeters.get(producer.id);if(meter){meter.video.pause();meter.video.srcObject=null;this.videoMeters.delete(producer.id);}
      const audio=this.meters.get(producer.id);if(audio){void audio.context.close();this.meters.delete(producer.id);}
      this.healthPaths.delete(producer.id);
      if(oldProcessing && oldProcessing!==candidate){this.disposeProcessor(source,oldProcessing);oldProcessing.raw.stop();if(oldProcessing.track!==old)oldProcessing.track.stop();}
      old?.stop();
      for(const extra of stream.getTracks())if(extra!==track)extra.stop();
      this.emitLocalTracks();
      return track;
    }catch(error){
      if(candidate && candidate!==oldProcessing){this.releaseProcessing(source);if(oldProcessing && generation===this.generation)this.processing.set(source,oldProcessing);}
      for(const captured of stream.getTracks())this.stopUnownedTrack(captured);
      this.stopUnownedTrack(old);
      throw error;
    }finally{release();if(this.sourceTails.get(source)===tail)this.sourceTails.delete(source);}
  }
  publishCamera() {
    return this.publish("camera");
  }
  publishMic() {
    return this.publish("mic");
  }
  publishScreen() {
    return this.publish("screen");
  }
  async unpublish(source: Source) {
    this.desired.delete(source);
    if(source!=='screen'){const preview=this.previews.get(source);this.previewIntents.delete(source);this.previews.delete(source);this.releaseProcessing(source);preview?.stop();if(preview)this.emitLocalTracks();}
    this.sourceIntents.delete(source);
    this.publishing.delete(source);
    const retained=this.retained.get(source);this.retained.delete(source);
    retained?.stop();
    const p = this.publications.get(source);
    if (!p) return;
    this.publications.delete(source);this.emitLocalTracks();
    p.close();
    if(p.track!==retained)p.track?.stop();
    p.track?.dispatchEvent(new Event("ended"));
    await this.request("closeProducer", { producerId: p.id });
  }
  /** Authoritative inventories owned by this Participant Connection. */
  mediaInventory(): Promise<{
    producers: {id:string;kind:string}[];
    consumers: {id:string;producerId:string;paused:boolean;preferredLayers?:{spatialLayer:number;temporalLayer?:number};currentLayers?:{spatialLayer:number;temporalLayer?:number}}[];
    transports: {id:string;direction:string}[];
  }> { return this.request("mediaInventory"); }
  private reportMedia:{at:number;kind:string;values:Record<string,number>}[]=[];
  private reportStates:{at:number;state:State}[]=[];
  private reportErrors:{at:number;code:string}[]=[];
  private rememberReportError(error:Error){
    const candidate=(error as Error & {code?:string}).code;
    const code=candidate && (authCodes.has(candidate)||['removed','banned','room_ended','processor_failed','media_recovery_exhausted','not_connected','request_timeout','invalid_poll','invalid_option','poll_closed','rate_limited'].includes(candidate))?candidate:'other';
    this.reportErrors.push({at:Date.now(),code});this.reportErrors=this.reportErrors.slice(-32);
  }
  private reportError(error:Error){this.rememberReportError(error);this.onError?.(error);}
  /** Explicit local export. Only enumerated states and numeric stats leave the SDK.
   * Never uploads, and never includes raw diagnostics, identities or device IDs. */
  async createProblemReport():Promise<string>{
    const allowedStates=['new','connecting','connected','disconnected','failed','closed','checking','completed'];
    const media=await Promise.all([...this.publications.values(),...this.consumers.values()].slice(0,32).map(async m=>{
      const rows=await this.boundedStats(m);
      return rows.filter(r=>['inbound-rtp','outbound-rtp','remote-inbound-rtp'].includes(r.type)).slice(0,4).map(r=>{
        const values:Record<string,number>={};
        for(const key of ['packetsLost','packetsReceived','packetsSent','jitter','roundTripTime','freezeCount','totalFreezesDuration','framesDecoded','framesEncoded'])if(typeof r[key]==='number'&&Number.isFinite(r[key]))values[key]=r[key];
        return {kind:m.kind==='audio'?'audio':'video',...values};
      });
    }));
    let deviceKinds:string[]=[];
    if(typeof navigator!=='undefined'&&navigator.mediaDevices){
      let timer:ReturnType<typeof setTimeout>|undefined;
      try{const devices=await Promise.race([navigator.mediaDevices.enumerateDevices(),new Promise<MediaDeviceInfo[]>(resolve=>{timer=setTimeout(()=>resolve([]),500);})]);deviceKinds=[...new Set(devices.map(d=>d.kind).filter(k=>['audioinput','audiooutput','videoinput'].includes(k)))];}catch{}finally{clearTimeout(timer);}
    }
    const agent=typeof navigator==='undefined'?'':navigator.userAgent;
    const browser=/Firefox\/(\d+)/.exec(agent)?.[0]??/Chrome\/(\d+)/.exec(agent)?.[0]??(/Version\/(\d+).*Safari/.exec(agent)?.[1]?'Safari':'unknown');
    const history=this.healthPhases.slice(-64).map(e=>({at:e.at,phase:allowedStates.includes(e.phase.split(':').at(-1)!)?e.phase.split(':').at(-1):'other'}));
    const layers=[...this.visibleDemand,...this.pinnedDemand].slice(0,32).map(d=>({spatial:Number.isFinite(d.spatialLayer)?d.spatialLayer:null,temporal:Number.isFinite(d.temporalLayer)?d.temporalLayer:null}));
    const report={version:1,sdkVersion:'0.1.0',at:Date.now(),browser,state:this.state,states:this.reportStates.slice(-32),connectionHistory:history,media:media.flat(),recentMedia:this.reportMedia.slice(-64),errors:this.reportErrors.slice(-32),deviceKinds,selection:{visible:this.visibleDemand.length,pinned:this.pinnedDemand.length,layers}};
    const encoded=JSON.stringify(report);
    return new TextEncoder().encode(encoded).length<=32768?encoded:JSON.stringify({version:1,sdkVersion:'0.1.0',at:report.at,state:this.state,truncated:true});
  }
  /** Redacted JSON suitable for a user-initiated problem report. No DOM discovery. */
  async exportDiagnostics(playback: {producerId:string;paused?:boolean;readyState?:number;playRejected?:boolean}[] = []):Promise<string> {
    const generation=this.generation;
    const sample=async()=>{
      const media=[...this.publications].map(([source,p])=>({direction:"send",source,producerId:p.id,consumerId:undefined as string|undefined,kind:p.kind,track:p.track,media:p as types.Producer|types.Consumer}));
      media.push(...[...this.consumers].map(([id,c])=>({direction:"recv",source:undefined as any,producerId:id,consumerId:c.id,kind:c.kind,track:c.track,media:c})));
      return Promise.all(media.slice(0,32).map(async entry=>{
        const rows=await this.boundedStats(entry.media);
        const r=entry.direction==="send"?sourceCounters(rows,"outbound-rtp"):rows.find(r=>r.type==="inbound-rtp"&&!r.isRemote);
        const counters:Record<string,number|null>={};
        for(const field of ["packetsSent","bytesSent","packetsReceived","bytesReceived","framesEncoded","framesDecoded","totalAudioEnergy"]){counters[field]=typeof r?.[field]==="number"?r[field]:null;}
        return {direction:entry.direction,source:entry.source,producerId:entry.producerId,consumerId:entry.consumerId,kind:entry.kind,
          sourceEnergy:entry.direction==="send"&&entry.kind==="audio"&&this.meters.get(entry.producerId)?.context.state==="running"?
            this.meters.get(entry.producerId)!.values.reduce((sum,v)=>sum+v*v,0)/this.meters.get(entry.producerId)!.values.length:null,
          track:entry.track?{enabled:entry.track.enabled,muted:entry.track.muted,state:entry.track.readyState}:null,counters};
      }));
    };
    const before=await sample();await new Promise(r=>setTimeout(r,1000));const after=await sample();
    if(generation!==this.generation)throw new JetbridgeError("obsolete_activation","Diagnostic activation changed");
    const media=after.map(row=>{
      const old=before.find(p=>p.producerId===row.producerId&&p.consumerId===row.consumerId);
      const delta:Record<string,number|null>={};
      for(const [key,value] of Object.entries(row.counters)){
        const previous=old?.counters[key];delta[key]=typeof value==="number"&&typeof previous==="number"&&value>=previous?value-previous:null;
      }
      return {...row,delta};
    });
    const paths=await Promise.all(this.mediaTransports().filter((t):t is types.Transport=>!!t).map(async t=>{
      const rows=await this.boundedStats(t);
      const selected=rows.find(r=>r.type==="transport"&&r.selectedCandidatePairId)?.selectedCandidatePairId;
      const pair=rows.find(r=>r.id===selected)||rows.find(r=>r.type==="candidate-pair"&&(r.selected||(r.nominated&&r.state==="succeeded")));
      const local=rows.find(r=>r.id===pair?.localCandidateId),remote=rows.find(r=>r.id===pair?.remoteCandidateId);
      return {id:t.id,direction:t.direction,state:t.connectionState,localClass:local?.candidateType??null,remoteClass:remote?.candidateType??null,protocol:local?.protocol??null};
    }));
    // Background health uses the cheap source/selection projection. A problem
    // report explicitly requests the full OS/Worker observations once.
    let diagnosticEvidence=this.serverEvidence;
    if(this.state==='joined'&&this.socket?.readyState===WebSocket.OPEN){
      try{diagnosticEvidence=await this.request('mediaEvidence');}catch{}
    }
    if(generation!==this.generation)throw new JetbridgeError("obsolete_activation","Diagnostic activation changed");
    const report={version:1,at:Date.now(),activation:generation,state:this.state,lastCloseReason:this.lastCloseReason,server:diagnosticEvidence??null,
      media,paths,health:this.mediaHealth(),recovery:this.healthEvents.slice(-60),recoveryPhases:this.healthPhases.slice(-160),
      playback:playback.filter(p=>this.consumers.has(p.producerId)).slice(0,32).map(p=>({producerId:p.producerId,paused:typeof p.paused==="boolean"?p.paused:undefined,readyState:typeof p.readyState==="number"?p.readyState:undefined,playRejected:typeof p.playRejected==="boolean"?p.playRejected:undefined}))};
    let encoded=JSON.stringify(report);
    if(new TextEncoder().encode(encoded).length>65536)encoded=JSON.stringify({version:1,at:report.at,activation:generation,state:this.state,truncated:true});
    return encoded;
  }
  async inboundStats() {
    const entries = [...this.consumers.entries()];
    const reports = await Promise.all(
      entries.map(([,c]) => c.getStats()),
    );
    return reports.flatMap((r, index) =>
      [...r.values()]
        .filter((v) => v.type === "inbound-rtp")
        .map((v) => ({
          producerId: entries[index][0],
          statsId: v.id as string,
          consumerId: entries[index][1].id,
          kind: v.kind,
          packetsReceived: v.packetsReceived as number,
          framesDecoded: v.framesDecoded as number | undefined,
          totalAudioEnergy: v.totalAudioEnergy as number | undefined,
          bytesReceived: v.bytesReceived as number,
        })),
    );
  }
  private async recover(sources: Source[], takeover: boolean) {
    const epoch = this.recoveryEpoch, config = this.options.recovery!;
    this.recovering = true;
    this.onRecoveryChange?.("recovering");
    let delays = takeover ? [1000,2000,4000,8000,16000,32000] : [250,500,1000,2000];
    try {
      for (let attempt = 0; attempt < delays.length; attempt++) {
        await new Promise(resolve => setTimeout(resolve, delays[attempt]));
        if (epoch !== this.recoveryEpoch) return;
        try {
          const grant = await config.freshGrant("reconnect");
          if (epoch !== this.recoveryEpoch) return;
          this.validateRecoveryGrant(grant);
          await this.connect(this.signalingUrl!);
          await this.join(grant);
          if (epoch !== this.recoveryEpoch) return;
          if (config.recapture) for (const source of sources) await this.publish(source);
          this.onRecoveryChange?.("media_pending");
          return;
        } catch (error) {
          if (epoch !== this.recoveryEpoch) return;
          this.socket?.close(); this.dispose();
          if (error instanceof AuthorizationError && error.code !== "replacement_unavailable") {
            this.onRecoveryChange?.("authority_required"); this.reportError(error); return;
          }
          if (error instanceof AuthorizationError && error.code === "replacement_unavailable" && !takeover) {
            takeover = true; delays = [1000,2000,4000,8000,16000,32000]; attempt = -1;
          }
          if (attempt === delays.length - 1) {this.onRecoveryChange?.("exhausted"); this.reportError(error as Error);}
        }
      }
    } finally { this.recovering = false; }
  }
  async leave() {
    ++this.recoveryEpoch;
    this.authorityRoute=undefined;
    this.desired.clear();
    const joined = this.state === "joined";
    ++this.generation;
    try {
      if (joined) await this.request("leave");
    } finally {
      this.socket?.close();
      this.dispose();
    }
  }
  private dispose(reason?: Error) {
    this.releasePreview();
    this.releaseProcessing('camera');this.releaseProcessing('mic');
    this.receiveCaption({type:'subscription',enabled:false});
    this.receiveTranscription(undefined);
    clearTimeout(this.reactionTimer);this.updateDaily({messages:[],hands:[],reactions:[],polls:[],pinned:null});
    this.sharedStage = undefined; this.visibleCameraLimit=DEFAULT_VISIBLE_CAMERA_LIMIT; this.onSharedStage?.(undefined);
    if(this.announced.size){this.announced.clear();this.onPublications?.(this.getPublications());}
    this.closeRetiredAudio();
    this.exhaustedSubscriptions.clear();this.policySelection.clear();this.policyPaused.clear();this.senderDemand.clear();this.demandRevision=0;
    ++this.generation;
    this.transportRepairs.clear();
    for(const id of this.layerSyncs.keys())this.clearDecoderLayer(id);
    this.keyframeRequests.clear();
    for(const m of this.videoMeters.values()){m.video.pause();m.video.srcObject=null;}this.videoMeters.clear();
    ++this.healthEpoch;clearTimeout(this.healthTimer);this.healthPaths.clear();this.seenProducers.clear();this.serverPackets.clear();this.serverEvidence=undefined;
    for(const meter of this.meters.values())void meter.context.close();this.meters.clear();
    this.sourceIntents.clear();
    this.sourceTails.clear();this.senderRepairs.clear();
    this.publishing.clear();
    this.tombstones.clear();
    this.subscriptions = Promise.resolve();
    this.pendingSubscriptions.clear();
    this.socket = undefined;
    clearTimeout(this.renewalTimer);clearTimeout(this.rosterSummaryTimer);this.rosterSummaryTimer=undefined;clearTimeout(this.participantsEmitTimer);this.participantsEmitTimer=undefined;
    for (const track of this.retained.values()) track.stop();
    this.retained.clear();
    for (const p of this.publications.values()) {p.close();p.track?.stop();}
    for (const c of this.consumers.values()) c.close();
    this.publications.clear();this.emitLocalTracks();this.onMediaHealth?.([]);
    this.consumers.clear();
    this.send?.close();
    this.recv?.close();
    this.recvAudio?.close();
    this.send = undefined;
    this.recv = undefined;
    this.recvAudio = undefined;
    this.separateReceiveKinds = false;
    this.device = undefined;
    this.buffered = [];
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(reason ?? new JetbridgeError("connection_closed", "Connection closed"));
    }
    this.pending.clear();
    this.change("closed");
  }
}

export {MeetingSession, attachTrack} from "./session.js";
export type {MeetingSnapshot, Participant, RemoteTrack, SessionCall} from "./session.js";

export type CallOptions = NonNullable<ConstructorParameters<typeof Call>[0]>;
