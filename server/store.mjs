import { get, put, del, list, head } from '@vercel/blob';

let database;
if (process.env.TAB_LOCAL_DB && !process.env.VERCEL) {
  const {DatabaseSync}=await import('node:sqlite');
  database=new DatabaseSync(process.env.TAB_LOCAL_DB);
  database.exec('CREATE TABLE IF NOT EXISTS objects(path TEXT PRIMARY KEY, body BLOB, version TEXT)');
}
export async function read(path){
  if(database){const r=database.prepare('SELECT body,version FROM objects WHERE path=?').get(path);return r&&{bytes:Buffer.from(r.body),tag:r.version}}
  const r=await get(path,{access:'private',useCache:false});
  if(!r)return null;
  return {bytes:Buffer.from(await new Response(r.stream).arrayBuffer()),tag:r.blob.etag};
}
export async function write(path,bytes,tag){
  if(database){
    const v=crypto.randomUUID();
    const r=tag?database.prepare('UPDATE objects SET body=?,version=? WHERE path=? AND version=?').run(bytes,v,path,tag):
      database.prepare('INSERT OR IGNORE INTO objects VALUES (?,?,?)').run(path,bytes,v);
    if(!r.changes)throw new Error('conflict');
    return;
  }
  await put(path,bytes,{access:'private',addRandomSuffix:false,...(tag?{ifMatch:tag,allowOverwrite:true}:{allowOverwrite:false})});
}
export async function size(path){
  if(database)return database.prepare('SELECT length(body) AS n FROM objects WHERE path=?').get(path)?.n;
  return (await head(path)).size;
}
export async function remove(path){
  if(database)database.prepare('DELETE FROM objects WHERE path=?').run(path);else await del(path);
}
export async function paths(prefix){
  if(database)return database.prepare('SELECT path FROM objects WHERE substr(path,1,?)=? ORDER BY path').all(prefix.length,prefix).map(r=>r.path);
  const keys=[];let cursor;
  do {const page=await list({prefix,cursor,limit:1000});keys.push(...page.blobs.map(b=>b.pathname));cursor=page.hasMore?page.cursor:null} while(cursor);
  return keys;
}
export async function record(path){const row=await read(path);return row&&{...JSON.parse(row.bytes),tag:row.tag}}
export function save(path,value,tag){return write(path,Buffer.from(JSON.stringify(value)),tag)}
