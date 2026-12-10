import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import handler from '../api/tab.mjs';
const root=resolve('dist');
if(!process.env.TAB_LOCAL_DB)throw new Error('Set TAB_LOCAL_DB to a private database path outside dist.');
http.createServer(async(req,res)=>{
 try{
  const u=new URL(req.url,'http://localhost');
  if(u.pathname==='/api/tab'){
   if(process.env.TAB_SIMULATION==='1'&&['prepare','broadcast','challenge','bind'].includes(u.searchParams.get('op'))){
    res.writeHead(403,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'Wallet transactions are disabled on this local desk.'}));return;
   }
   if(req.method==='POST'){
    let length=0;const chunks=[];
    for await(const chunk of req){length+=chunk.length;if(length>3000000){res.writeHead(413);res.end();return}chunks.push(chunk)}
    req.body=JSON.parse(Buffer.concat(chunks).toString()||'{}');
   }
   await handler(req,res);return;
  }
  const path=resolve(root,'.'+decodeURIComponent(u.pathname==='/'?'/index.html':u.pathname));
  if(!path.startsWith(root+sep)){res.writeHead(403);res.end();return}
  const data=await readFile(path);
  res.setHeader('Content-Type',({'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.png':'image/png'})[extname(path)]||'application/octet-stream');res.end(data);
 }catch{res.writeHead(404);res.end()}
}).listen(Number(process.env.PORT||4390),'127.0.0.1');
