import type {Readable} from 'node:stream'
// Metadata normally lives in <head>; stop downloading before the page body.
export function readMetadataHead(source:Readable,limit=1024*1024):Promise<string>{
 return new Promise((resolve,reject)=>{const chunks:Buffer[]=[];let size=0,finished=false
 const finish=()=>{if(finished)return;finished=true;const html=Buffer.concat(chunks).toString('utf8');if(size)resolve(html);else reject(new Error('内容为空'));source.destroy()}
 source.on('data',(value:Buffer|string)=>{if(finished)return;const chunk=Buffer.isBuffer(value)?value:Buffer.from(value);const part=chunk.subarray(0,Math.max(0,limit-size));chunks.push(part);size+=part.length;const html=Buffer.concat(chunks).toString('utf8');const end=/<\/head\s*>|<body(?:\s|>)/i.exec(html);if(end){const head=html.slice(0,end.index);finished=true;resolve(head);source.destroy()}else if(size>=limit)finish()})
 source.on('end',finish);source.on('error',error=>{if(!finished){finished=true;reject(error)}});source.on('close',()=>{if(!finished){finished=true;reject(new Error('网页读取中断'))}})
 })
}
