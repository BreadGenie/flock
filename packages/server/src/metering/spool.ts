import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
// SQLite FULL commits precede checkpoint acknowledgement. Never delete before receipt.
export class Spool {
 private db: DatabaseSync;
 private batching=false;
 private retirementAfter='';
 private delivered=0;
 private lastBatch:{records:number;requestMs:number;ackMs:number}|undefined;
 private deliveryStarted=Date.now();
 constructor(path:string, private maxPending=100000, private limits:{maxPendingBytes?:number;maxActive?:number;maxCursors?:number}={}) {
  mkdirSync(dirname(path),{recursive:true,mode:0o700});
  this.db=new DatabaseSync(path);
  this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
   CREATE TABLE IF NOT EXISTS observations(identity TEXT PRIMARY KEY, body TEXT NOT NULL, emitted INTEGER NOT NULL DEFAULT 0);
   CREATE TABLE IF NOT EXISTS records(id INTEGER PRIMARY KEY, body TEXT NOT NULL, ack INTEGER NOT NULL DEFAULT 0);
   CREATE INDEX IF NOT EXISTS records_pending ON records(ack,id);
   CREATE TABLE IF NOT EXISTS delivery_rejection(id INTEGER PRIMARY KEY, code TEXT NOT NULL, since INTEGER NOT NULL);
   CREATE TABLE IF NOT EXISTS active(identity TEXT PRIMARY KEY, body TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS deferred(id INTEGER PRIMARY KEY, body TEXT NOT NULL);
   CREATE INDEX IF NOT EXISTS deferred_source ON deferred(json_extract(body,'$.source_id'),id);
   CREATE INDEX IF NOT EXISTS active_source ON active(json_extract(body,'$.source_id'));
   CREATE TABLE IF NOT EXISTS restart_tails(identity TEXT PRIMARY KEY, body TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS retired_sources(identity TEXT PRIMARY KEY);
   CREATE TABLE IF NOT EXISTS cursors(identity TEXT PRIMARY KEY, sequence TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS capacity(id INTEGER PRIMARY KEY CHECK(id=1), pending INTEGER NOT NULL, bytes INTEGER NOT NULL, active INTEGER NOT NULL);
   INSERT OR IGNORE INTO capacity SELECT 1, COUNT(*), COALESCE(SUM(length(CAST(body AS BLOB))),0), (SELECT COUNT(*) FROM active) FROM records WHERE ack=0;
   CREATE TRIGGER IF NOT EXISTS rejection_ack AFTER UPDATE OF ack ON records WHEN OLD.ack=0 AND NEW.ack=1 BEGIN
    DELETE FROM delivery_rejection WHERE id=NEW.id; END;
   CREATE TRIGGER IF NOT EXISTS rejection_delete AFTER DELETE ON records BEGIN
    DELETE FROM delivery_rejection WHERE id=OLD.id; END;
   CREATE TRIGGER IF NOT EXISTS record_insert AFTER INSERT ON records WHEN NEW.ack=0 BEGIN
    UPDATE capacity SET pending=pending+1, bytes=bytes+length(CAST(NEW.body AS BLOB)) WHERE id=1; END;
   CREATE TRIGGER IF NOT EXISTS record_ack AFTER UPDATE OF ack ON records WHEN OLD.ack=0 AND NEW.ack=1 BEGIN
    UPDATE capacity SET pending=pending-1, bytes=bytes-length(CAST(OLD.body AS BLOB)) WHERE id=1; END;
   CREATE TRIGGER IF NOT EXISTS record_delete AFTER DELETE ON records WHEN OLD.ack=0 BEGIN
    UPDATE capacity SET pending=pending-1, bytes=bytes-length(CAST(OLD.body AS BLOB)) WHERE id=1; END;
   CREATE TRIGGER IF NOT EXISTS active_insert AFTER INSERT ON active BEGIN UPDATE capacity SET active=active+1 WHERE id=1; END;
   CREATE TRIGGER IF NOT EXISTS active_delete AFTER DELETE ON active BEGIN UPDATE capacity SET active=active-1 WHERE id=1; END;`);
  for(const table of ['records','deferred'])this.db.exec(`CREATE INDEX IF NOT EXISTS ${table}_identity ON ${table}(json_array(json_extract(body,'$.project'),json_extract(body,'$.source_id'),json_extract(body,'$.boot_id'),json_extract(body,'$.execution_generation'),json_extract(body,'$.leg_type'))${table==='records'?',ack':''});`);
 }
 append(sample:Record<string,unknown>) {
  const identity=JSON.stringify([sample.project,sample.source_id,sample.boot_id,sample.execution_generation,sample.leg_type]);
  const ownTransaction=!this.batching;
  if(ownTransaction)this.db.exec('BEGIN IMMEDIATE');
  try {
   this.assertUnretired(identity);
   const prior=this.db.prepare('SELECT sequence FROM cursors WHERE identity=?').get(identity) as any;
   // Only control-confirmed terminal sources can leave this finite budget.
   if(!prior && (this.db.prepare('SELECT COUNT(*) AS n FROM cursors').get() as any).n >= (this.limits.maxCursors??100000)) throw Error('metering_cursor_full');
   const sequence=(BigInt(prior?.sequence??'0')+1n).toString();
   const body={...sample,sequence};
   const isActive=this.db.prepare('SELECT 1 FROM active WHERE identity=?').get(identity);
   const capacity=this.db.prepare('SELECT pending,bytes,active FROM capacity WHERE id=1').get() as any;
   if(!isActive && capacity.active>=(this.limits.maxActive??10000)) throw Error('metering_active_full');
   if(capacity.pending>=this.maxPending || capacity.bytes+Buffer.byteLength(JSON.stringify(body))>(this.limits.maxPendingBytes??64*1024*1024)) throw Error('metering_spool_full');
   this.db.prepare('INSERT OR REPLACE INTO cursors VALUES(?,?)').run(identity,sequence);
   this.db.prepare('DELETE FROM records WHERE ack=1').run();
   this.db.prepare('INSERT INTO records(body) VALUES(?)').run(JSON.stringify(body));
   this.db.prepare('INSERT INTO active VALUES(?,?) ON CONFLICT(identity) DO UPDATE SET body=excluded.body').run(identity,JSON.stringify(body));
   if(sample.waived===true && ['gateway_restart','unprovable_close_tail'].includes(String(sample.reason))){
    this.db.prepare('DELETE FROM active WHERE identity=?').run(identity);
    this.db.prepare('DELETE FROM restart_tails WHERE identity=?').run(identity);
   }
   if(ownTransaction)this.db.exec('COMMIT'); return body;
  } catch(e) { if(ownTransaction)this.db.exec('ROLLBACK');throw e; }
 }
 // One FULL durability boundary per native sampling tick, with all-or-none
 // capacity/cursor updates. No transaction is held across asynchronous media I/O.
 appendMany(samples:Record<string,unknown>[]){
  if(!samples.length)return [];
  this.db.exec('BEGIN IMMEDIATE');this.batching=true;
  try{const rows=samples.map(sample=>this.append(sample));this.db.exec('COMMIT');return rows;}
  catch(error){this.db.exec('ROLLBACK');throw error;}
  finally{this.batching=false;}
 }
 /** Commit the measurement and terminal observation atomically. Replay of the
  * same immutable source uses the existing cursor or retirement receipt. */
 complete(sample:Record<string,unknown>){
  const identity=this.identity(sample);
  if(this.db.prepare('SELECT 1 FROM cursors WHERE identity=? UNION SELECT 1 FROM retired_sources WHERE identity=?').get(identity,identity))return;
  this.appendMany([sample,{...sample,waived:true,reason:'unprovable_close_tail'}]);
 }
 // Exact observations spill durably when the delivery queue is full. They are
 // never coalesced: duration windows carry independent liveness evidence.
 retainMany(samples:Record<string,unknown>[]){
  if(!samples.length)return;
  if(!(this.db.prepare('SELECT 1 FROM deferred LIMIT 1').get())){
   try{this.appendMany(samples);return;}
   catch(error){if((error as Error).message!=='metering_spool_full')throw error;}
  }
  this.db.exec('BEGIN IMMEDIATE');
  try{
   for(const sample of samples){this.assertUnretired(this.identity(sample));this.db.prepare('INSERT INTO deferred(body) VALUES(?)').run(JSON.stringify(sample));}
   this.db.exec('COMMIT');
  }catch(error){this.db.exec('ROLLBACK');throw error;}
 }
 // Native observations remain FULL-durable every 500 ms. Only contiguous
 // duration windows coalesce; gaps and source changes retain separate evidence.
 observeMany(samples:Record<string,unknown>[],force=false,promptConnections:ReadonlySet<string>=new Set()){
  this.db.exec('BEGIN IMMEDIATE');
  try{
   for(const sample of samples){
    const identity=JSON.stringify([sample.project,sample.source_id,sample.boot_id,sample.execution_generation,sample.leg_type]);
    this.assertUnretired(identity);
    const prior=this.db.prepare('SELECT body,emitted FROM observations WHERE identity=?').get(identity) as any;
    let body:any={...sample},emitted=prior?.emitted??0;
    const old=prior?.body?JSON.parse(prior.body):undefined;
    const duration=sample.leg_type==='duration';
    const publish=(value:any)=>this.db.prepare('INSERT INTO deferred(body) VALUES(?)').run(JSON.stringify(value));
    if(old && duration && (old.window_end!==sample.window_start || Date.parse(String(sample.window_end))-Date.parse(old.window_start)>10000)){publish(old);emitted++;}
    else if(old){
     if(duration)body={...body,window_start:old.window_start,observations:[...(old.observations??[old.window_start,old.window_end]),sample.window_end]};
    }
    const start=duration?body.window_start:(old?.checkpoint_start??sample.window_end);
    if(!duration)body.checkpoint_start=start;
    // Overlapping native transports can add several union endpoints per tick.
    // Publish before exceeding control's unchanged 32-point liveness bound.
    if(force || (duration&&body.observations?.length>=32) || (!duration&&promptConnections.has(String(sample.connection))) || emitted<4 || Date.parse(String(body.window_end))-Date.parse(String(start))>=(duration?9000:4000)){
     const {checkpoint_start,...checkpoint}=body;publish(checkpoint);body=null;emitted++;
    }
    if(!prior && (this.db.prepare('SELECT COUNT(*) AS n FROM observations').get() as any).n>=(this.limits.maxActive??10000))throw Error('metering_active_full');
    this.db.prepare('INSERT INTO observations VALUES(?,?,?) ON CONFLICT(identity) DO UPDATE SET body=excluded.body,emitted=excluded.emitted').run(identity,JSON.stringify(body),emitted);
   }
   this.db.exec('COMMIT');
  }catch(error){this.db.exec('ROLLBACK');throw error;}
  this.drainDeferred();
 }
 checkpoint(){this.flushObservations(undefined,false);}
 private flushObservations(source?:string,retire=true){
  this.db.exec('BEGIN IMMEDIATE');
  try{
   const rows=this.db.prepare('SELECT identity,body FROM observations').all() as any[];
   for(const row of rows){
    const body=JSON.parse(row.body);if(source && body?.source_id!==source && JSON.parse(row.identity)[1]!==source)continue;
    if(body){const {checkpoint_start,...checkpoint}=body;this.db.prepare('INSERT INTO deferred(body) VALUES(?)').run(JSON.stringify(checkpoint));}
    if(retire)this.db.prepare('DELETE FROM observations WHERE identity=?').run(row.identity);
    else this.db.prepare("UPDATE observations SET body='null' WHERE identity=?").run(row.identity);
   }
   this.db.exec('COMMIT');
  }catch(error){this.db.exec('ROLLBACK');throw error;}
  this.drainDeferred();
 }
 private drainDeferred(){
  const rows=this.db.prepare('SELECT id,body FROM deferred ORDER BY id LIMIT 32').all() as any[];
  if(!rows.length)return;
  // Bound synchronous work between network requests; one FULL commit transfers
  // this ordered prefix, including cursor advancement and deferred deletion.
  this.db.exec('BEGIN IMMEDIATE');this.batching=true;
  try{
   for(const row of rows){
    try{this.append(JSON.parse(row.body));}
    // A saturated cursor budget must not prevent reaching the retirement sweep.
    catch(error){if(['metering_spool_full','metering_cursor_full'].includes((error as Error).message))break;throw error;}
    this.db.prepare('DELETE FROM deferred WHERE id=?').run(row.id);
   }
   this.db.exec('COMMIT');
  }catch(error){this.db.exec('ROLLBACK');throw error;}
  finally{this.batching=false;}
 }
 async flush(send:(body:any)=>Promise<any>) {
  for(const row of this.db.prepare('SELECT id,body FROM records WHERE ack=0 ORDER BY id LIMIT 100').all() as any[]) {
   const result=await send(JSON.parse(row.body));
   if(result.accepted!==true) throw Error('usage_not_accepted');
   this.db.prepare('UPDATE records SET ack=1 WHERE id=?').run(row.id);
  }
  this.drainRestartTails();
 }
 async flushBatch(send:(checkpoints:any[])=>Promise<{results:{accepted:boolean}[];error?:{code:string}}>, maxBatch=128, keepGoing=()=>true) {
  while(keepGoing()){
   const pending=this.db.prepare('SELECT id,body FROM records WHERE ack=0 ORDER BY id LIMIT 128').all() as any[];
   if(!pending.length){
    this.drainRestartTails();
    if(this.health().pending)continue;
    break;
   }
   const batch:typeof pending=[],checkpoints:any[]=[];
   const project=JSON.parse(pending[0].body).project;
   let bytes=Buffer.byteLength('{"checkpoints":[]}');
   for(const row of pending){
    const checkpoint=JSON.parse(row.body);
    if(batch.length===maxBatch || checkpoint.project!==project)break;
    const added=Buffer.byteLength(JSON.stringify(checkpoint))+(batch.length?1:0);
    if(bytes+added>131072)break;
    bytes+=added;batch.push(row);checkpoints.push(checkpoint);
   }
   if(!batch.length)throw Error('usage_checkpoint_too_large');
   const started=performance.now();
   const result=await send(checkpoints);
   const received=performance.now();
   if(!Array.isArray(result.results)||result.results.length>batch.length||result.results.some(r=>r.accepted!==true))throw Error('usage_not_accepted');
   // The response acknowledges only the committed prefix. A lost response or
   // an invalid acknowledgement leaves custody unchanged for idempotent replay.
   this.db.exec('BEGIN IMMEDIATE');
   try{
    for(const row of batch.slice(0,result.results.length))this.db.prepare('UPDATE records SET ack=1 WHERE id=?').run(row.id);
    this.db.exec('COMMIT');
   }catch(error){this.db.exec('ROLLBACK');throw error;}
   this.lastBatch={records:result.results.length,requestMs:received-started,ackMs:performance.now()-received};
   this.delivered+=result.results.length;
   if(result.error){
    const head=batch[result.results.length];
    if(head)this.db.prepare('INSERT INTO delivery_rejection VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET code=excluded.code').run(head.id,result.error.code,Date.now());
    throw Error(result.error.code);
   }
   if(result.results.length!==batch.length)throw Error('usage_not_accepted');
  }
  this.drainRestartTails();
 }
 recover(){
  this.flushObservations();
  // Reserve restart custody independently of the full pending-record budget.
  // The source cursor and every pending checkpoint remain untouched.
  this.db.exec('BEGIN IMMEDIATE');
  try{
   this.db.exec('INSERT OR IGNORE INTO restart_tails SELECT identity,body FROM active; DELETE FROM active;');
   for(const row of this.db.prepare('SELECT body FROM deferred ORDER BY id').iterate() as Iterable<any>){
    const b=JSON.parse(row.body),identity=JSON.stringify([b.project,b.source_id,b.boot_id,b.execution_generation,b.leg_type]);
    if(b.waived)this.db.prepare('DELETE FROM restart_tails WHERE identity=?').run(identity);
    else this.db.prepare('INSERT OR REPLACE INTO restart_tails VALUES(?,?)').run(identity,row.body);
   }
   this.db.exec('COMMIT');
  }catch(error){this.db.exec('ROLLBACK');throw error;}
  this.drainRestartTails();
 }
 private identity(sample:Record<string,unknown>){return JSON.stringify([sample.project,sample.source_id,sample.boot_id,sample.execution_generation,sample.leg_type]);}
 private assertUnretired(identity:string){
  if(this.db.prepare('SELECT 1 FROM retired_sources WHERE identity=?').get(identity))throw Error('metering_source_retired');
 }
 private referenced(identity:string){
  for(const table of ['active','restart_tails','observations'])if(this.db.prepare(`SELECT 1 FROM ${table} WHERE identity=?`).get(identity))return true;
  for(const table of ['records','deferred'])if(this.db.prepare(`SELECT 1 FROM ${table} WHERE json_array(json_extract(body,'$.project'),json_extract(body,'$.source_id'),json_extract(body,'$.boot_id'),json_extract(body,'$.execution_generation'),json_extract(body,'$.leg_type'))=? ${table==='records'?'AND ack=0':''} LIMIT 1`).get(identity))return true;
  return false;
 }
 // No network I/O inside a SQLite transaction. The control receipt and every
 // local reference are revalidated after the asynchronous boundary.
 async retire(confirm:(sources:{identity:string;sequence:string}[])=>Promise<{retired:{identity:string;sequence:string}[]}>){
  const rows=this.db.prepare('SELECT identity,sequence FROM cursors WHERE identity>? ORDER BY identity LIMIT 128').all(this.retirementAfter) as {identity:string;sequence:string}[];
  this.retirementAfter=rows.length===128?rows[127].identity:'';
  const candidates=rows.filter(row=>!this.referenced(row.identity));
  if(!candidates.length)return;
  const result=await confirm(candidates);
  if(!Array.isArray(result.retired))throw Error('invalid_retirement_receipt');
  this.db.exec('BEGIN IMMEDIATE');
  try{
   for(const row of result.retired){
    if(!candidates.some(c=>c.identity===row.identity&&c.sequence===row.sequence))throw Error('invalid_retirement_receipt');
    const current=this.db.prepare('SELECT sequence FROM cursors WHERE identity=?').get(row.identity) as any;
    if(current?.sequence!==row.sequence || this.referenced(row.identity))continue;
    this.db.prepare('INSERT OR IGNORE INTO retired_sources VALUES(?)').run(row.identity);
    this.db.prepare('DELETE FROM cursors WHERE identity=? AND sequence=?').run(row.identity,row.sequence);
   }
   this.db.exec('COMMIT');
  }catch(error){this.db.exec('ROLLBACK');throw error;}
 }
 private drainRestartTails(){
  this.drainDeferred();
  if(this.db.prepare('SELECT 1 FROM deferred LIMIT 1').get())return;
  for(const row of this.db.prepare('SELECT body FROM restart_tails').all() as any[]){
   try{this.append({...JSON.parse(row.body),waived:true,reason:'gateway_restart'});}
   catch(error){if((error as Error).message==='metering_spool_full')return;throw error;}
  }
 }
 finish(source:string){
  this.flushObservations(source);
  const latest=new Map<string,any>();
  for(const row of [...this.db.prepare("SELECT body FROM active WHERE json_extract(body,'$.source_id')=?").all(source),
   ...this.db.prepare(`SELECT body FROM deferred WHERE id IN (
    SELECT MAX(id) FROM deferred WHERE json_extract(body,'$.source_id')=? GROUP BY
    json_extract(body,'$.project'),json_extract(body,'$.boot_id'),
    json_extract(body,'$.execution_generation'),json_extract(body,'$.leg_type')) ORDER BY id`).all(source)] as any[]){
   const b=JSON.parse(row.body);if(b.source_id===source)latest.set(JSON.stringify([b.project,b.source_id,b.boot_id,b.execution_generation,b.leg_type]),b);
  }
  this.retainMany([...latest.values()].filter(b=>!b.waived).map(b=>({...b,waived:true,reason:'unprovable_close_tail'})));
 }
 health(){
  const pending=(this.db.prepare('SELECT pending FROM capacity WHERE id=1').get() as any).pending as number;
  const row=this.db.prepare("SELECT d.*,json_extract(r.body,'$.window_end') AS windowEnd FROM delivery_rejection d JOIN records r ON r.id=d.id WHERE r.ack=0 ORDER BY r.id LIMIT 1").get() as any;
  const end=typeof row?.windowEnd==='string'?Date.parse(row.windowEnd.replace(' ','T')+(/(?:Z|[+-]\d\d:\d\d)$/.test(row.windowEnd)?'':'Z')):NaN;
  const oldest=this.db.prepare("SELECT json_extract(body,'$.window_end') AS end FROM records WHERE ack=0 ORDER BY id LIMIT 1").get() as any;
  const oldestMs=typeof oldest?.end==='string'?Date.parse(oldest.end.replace(' ','T')+(/(?:Z|[+-]\d\d:\d\d)$/.test(oldest.end)?'':'Z')):NaN;
  const used=(this.db.prepare('SELECT COUNT(*) AS n FROM cursors').get() as any).n as number;
  const limit=this.limits.maxCursors??100000;
  return {pending,cursors:{used,limit,full:used>=limit},lastBatch:this.lastBatch,deferred:(this.db.prepare('SELECT COUNT(*) AS n FROM deferred').get() as any).n,oldestPendingAgeSeconds:Number.isFinite(oldestMs)?Math.max(0,(Date.now()-oldestMs)/1000):null,deliveryRecordsPerSecond:this.delivered/Math.max(1,(Date.now()-this.deliveryStarted)/1000),rejected:row?{id:row.id,code:row.code,windowEnd:row.windowEnd,windowAgeSeconds:Number.isFinite(end)?Math.max(0,(Date.now()-end)/1000):undefined,ageSeconds:Math.max(0,(Date.now()-row.since)/1000),quarantineCommand:'python3 scripts/quarantine-checkpoint.py --checkpoint <reviewed-exact-head.json> --reason <reviewed-reason> --operator-credential-file <private-file>'}:null};
 }
 close(){this.db.close();}
}
