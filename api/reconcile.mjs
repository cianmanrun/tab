import {totals} from '../server/funding.mjs';
export default async function handler(req,res){
 if(req.method!=='GET'||!process.env.CRON_SECRET||req.headers.authorization!=='Bearer '+process.env.CRON_SECRET){res.status(403).end();return}
 await totals(null,true);res.setHeader('Cache-Control','no-store');res.status(200).json({ok:true});
}
