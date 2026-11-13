import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
// SQLite FULL commits precede checkpoint acknowledgement. Never delete before receipt.
export class Spool {
 private db: DatabaseSync;
 private batching=false;
 constructor(path:string, private maxPending=100000, private limits:{maxPendingBytes?:number;maxActive?:number;maxCursors?:number}={}) {
  mkdirSync(dirname(path),{recursive:true,mode:0o700});
  this.db=new DatabaseSync(path);
  this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
   CREATE TABLE IF NOT EXISTS records(id INTEGER PRIMARY KEY, body TEXT NOT NULL, ack INTEGER NOT NULL DEFAULT 0);
   CREATE INDEX IF NOT EXISTS records_pending ON records(ack,id);
   CREATE TABLE IF NOT EXISTS delivery_rejection(id INTEGER PRIMARY KEY, code TEXT NOT NULL, since INTEGER NOT NULL);
   CREATE TABLE IF NOT EXISTS active(identity TEXT PRIMARY KEY, body TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS restart_tails(identity TEXT PRIMARY KEY, body TEXT NOT NULL);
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
 }
 append(sample:Record<string,unknown>) {
  const identity=JSON.stringify([sample.project,sample.source_id,sample.boot_id,sample.execution_generation,sample.leg_type]);
  const ownTransaction=!this.batching;
  if(ownTransaction)this.db.exec('BEGIN IMMEDIATE');
  try {
   const prior=this.db.prepare('SELECT sequence FROM cursors WHERE identity=?').get(identity) as any;
   // Retain source cursors for the spool lifetime: eviction would reopen an old
   // cumulative counter. At the finite cap, fail closed for new sources.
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
   if(sample.waived===true && sample.reason==='gateway_restart'){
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
 async flush(send:(body:any)=>Promise<any>) {
  for(const row of this.db.prepare('SELECT id,body FROM records WHERE ack=0 ORDER BY id LIMIT 100').all() as any[]) {
   const result=await send(JSON.parse(row.body));
   if(result.accepted!==true) throw Error('usage_not_accepted');
   this.db.prepare('UPDATE records SET ack=1 WHERE id=?').run(row.id);
  }
  this.drainRestartTails();
 }
 async flushBatch(send:(checkpoints:any[])=>Promise<{results:{accepted:boolean}[];error?:{code:string}}>) {
  const pending=this.db.prepare('SELECT id,body FROM records WHERE ack=0 ORDER BY id LIMIT 100').all() as any[];
  while(pending.length){
   const batch:typeof pending=[],checkpoints:any[]=[];
   const project=JSON.parse(pending[0].body).project;
   for(const row of pending){
    const checkpoint=JSON.parse(row.body);
    if(batch.length===16 || checkpoint.project!==project)break;
    if(Buffer.byteLength(JSON.stringify({checkpoints:[...checkpoints,checkpoint]}))>16384)break;
    batch.push(row);checkpoints.push(checkpoint);
   }
   if(!batch.length)throw Error('usage_checkpoint_too_large');
   const result=await send(checkpoints);
   if(!Array.isArray(result.results)||result.results.length>batch.length||result.results.some(r=>r.accepted!==true))throw Error('usage_not_accepted');
   // The response acknowledges only the committed prefix. A lost response or
   // an invalid acknowledgement leaves custody unchanged for idempotent replay.
   this.db.exec('BEGIN IMMEDIATE');
   try{
    for(const row of batch.slice(0,result.results.length))this.db.prepare('UPDATE records SET ack=1 WHERE id=?').run(row.id);
    this.db.exec('COMMIT');
   }catch(error){this.db.exec('ROLLBACK');throw error;}
   if(result.error){
    const head=batch[result.results.length];
    if(head)this.db.prepare('INSERT INTO delivery_rejection VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET code=excluded.code').run(head.id,result.error.code,Date.now());
    throw Error(result.error.code);
   }
   if(result.results.length!==batch.length)throw Error('usage_not_accepted');
   pending.splice(0,batch.length);
  }
  this.drainRestartTails();
 }
 recover(){
  // Reserve restart custody independently of the full pending-record budget.
  // The source cursor and every pending checkpoint remain untouched.
  this.db.exec('BEGIN IMMEDIATE');
  try{
   this.db.exec('INSERT OR IGNORE INTO restart_tails SELECT identity,body FROM active; DELETE FROM active; COMMIT');
  }catch(error){this.db.exec('ROLLBACK');throw error;}
  this.drainRestartTails();
 }
 private drainRestartTails(){
  for(const row of this.db.prepare('SELECT body FROM restart_tails').all() as any[]){
   try{this.append({...JSON.parse(row.body),waived:true,reason:'gateway_restart'});}
   catch(error){if((error as Error).message==='metering_spool_full')return;throw error;}
  }
 }
 finish(source:string){
  for(const row of this.db.prepare('SELECT identity,body FROM active').all() as any[]){
   const b=JSON.parse(row.body);if(b.source_id!==source)continue;
   this.append({...b,waived:true,reason:'unprovable_close_tail'});
   this.db.prepare('DELETE FROM active WHERE identity=?').run(row.identity);
  }
 }
 health(){
  const pending=(this.db.prepare('SELECT pending FROM capacity WHERE id=1').get() as any).pending as number;
  const row=this.db.prepare("SELECT d.*,json_extract(r.body,'$.window_end') AS windowEnd FROM delivery_rejection d JOIN records r ON r.id=d.id WHERE r.ack=0 ORDER BY r.id LIMIT 1").get() as any;
  const end=typeof row?.windowEnd==='string'?Date.parse(row.windowEnd.replace(' ','T')+(/(?:Z|[+-]\d\d:\d\d)$/.test(row.windowEnd)?'':'Z')):NaN;
  return {pending,rejected:row?{id:row.id,code:row.code,windowEnd:row.windowEnd,windowAgeSeconds:Number.isFinite(end)?Math.max(0,(Date.now()-end)/1000):undefined,ageSeconds:Math.max(0,(Date.now()-row.since)/1000),quarantineCommand:'python3 scripts/quarantine-checkpoint.py --checkpoint <reviewed-exact-head.json> --reason <reviewed-reason> --operator-credential-file <private-file>'}:null};
 }
 close(){this.db.close();}
}
