import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
// SQLite FULL commits precede checkpoint acknowledgement. Never delete before receipt.
export class Spool {
 private db: DatabaseSync;
 constructor(path:string, private maxPending=100000) {
  mkdirSync(dirname(path),{recursive:true,mode:0o700});
  this.db=new DatabaseSync(path);
  this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
   CREATE TABLE IF NOT EXISTS records(id INTEGER PRIMARY KEY, body TEXT NOT NULL, ack INTEGER NOT NULL DEFAULT 0);
   CREATE TABLE IF NOT EXISTS active(identity TEXT PRIMARY KEY, body TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS cursors(identity TEXT PRIMARY KEY, sequence TEXT NOT NULL);`);
 }
 append(sample:Record<string,unknown>) {
  const identity=JSON.stringify([sample.project,sample.source_id,sample.boot_id,sample.execution_generation,sample.leg_type]);
  this.db.exec('BEGIN IMMEDIATE');
  try {
   if (Number((this.db.prepare('SELECT COUNT(*) AS n FROM records WHERE ack=0').get() as any).n)>=this.maxPending) throw Error('metering_spool_full');
   const prior=this.db.prepare('SELECT sequence FROM cursors WHERE identity=?').get(identity) as any;
   const sequence=(BigInt(prior?.sequence??'0')+1n).toString();
   const body={...sample,sequence};
   this.db.prepare('INSERT OR REPLACE INTO cursors VALUES(?,?)').run(identity,sequence);
   this.db.prepare('DELETE FROM records WHERE ack=1').run();
   this.db.prepare('INSERT INTO records(body) VALUES(?)').run(JSON.stringify(body));
   this.db.prepare('INSERT OR REPLACE INTO active VALUES(?,?)').run(identity,JSON.stringify(body));
   this.db.exec('COMMIT'); return body;
  } catch(e) { this.db.exec('ROLLBACK');throw e; }
 }
 async flush(send:(body:any)=>Promise<any>) {
  for(const row of this.db.prepare('SELECT id,body FROM records WHERE ack=0 ORDER BY id LIMIT 100').all() as any[]) {
   const result=await send(JSON.parse(row.body));
   if(result.accepted!==true) throw Error('usage_not_accepted');
   this.db.prepare('UPDATE records SET ack=1 WHERE id=?').run(row.id);
  }
 }
 recover(){
  for(const row of this.db.prepare('SELECT identity,body FROM active').all() as any[]){
   this.append({...JSON.parse(row.body),waived:true,reason:'gateway_restart'});
   this.db.prepare('DELETE FROM active WHERE identity=?').run(row.identity);
  }
 }
 finish(source:string){
  for(const row of this.db.prepare('SELECT identity,body FROM active').all() as any[]){
   const b=JSON.parse(row.body);if(b.source_id!==source)continue;
   this.append({...b,waived:true,reason:'unprovable_close_tail'});
   this.db.prepare('DELETE FROM active WHERE identity=?').run(row.identity);
  }
 }
 close(){this.db.close();}
}
