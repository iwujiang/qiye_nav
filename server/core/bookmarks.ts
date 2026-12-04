import {randomUUID} from 'node:crypto'
import {validateLinkFields} from './validation.ts'
import {BOOKMARK_MAX_BYTES} from '../../shared/limits.ts'
import { parseHTML } from 'linkedom'
import { Store, fail, validUrl } from './store.ts'
import type { User } from '../../shared/types.ts'
interface Entry { path: string[]; name: string; url: string }
export function parseBookmarks(html: string): Entry[] {
 if(typeof html!=='string'||Buffer.byteLength(html)>BOOKMARK_MAX_BYTES)fail(400,'书签文件须小于5MB');if(!/<dl\b/i.test(html))fail(400,'不是有效的浏览器HTML书签文件');
 const entries:Entry[]=[],stack:string[][]=[[]];let folder:string|null=null;
 // Netscape bookmark files omit closing DT/P tags. Track DL tokens directly so
 // a folder's following siblings are not mistaken for children by a DOM parser.
 const tokens=html.matchAll(/<dl\b[^>]*>|<\/dl\s*>|<h3\b[^>]*>[\s\S]*?<\/h3\s*>|<a\b[^>]*>[\s\S]*?<\/a\s*>/gi);
 for(const [token] of tokens){if(/^<dl\b/i.test(token)){const path=stack.at(-1)||[];stack.push(folder?[...path,folder]:[...path]);folder=null;if(stack.length>100)fail(400,'书签嵌套过深')}else if(/^<\/dl/i.test(token)){if(stack.length>1)stack.pop();folder=null}else if(/^<h3\b/i.test(token)){const {document}=parseHTML(token);folder=(document.querySelector('h3')?.textContent||'未命名分类').trim().slice(0,80)}else{const {document}=parseHTML(token),anchor=document.querySelector('a');if(!anchor)continue;const url=anchor.getAttribute('href')||anchor.getAttribute('HREF')||'';if(validUrl(url)){const path=stack.at(-1)||[];entries.push({path:path.length?[...path]:['导入书签'],name:(anchor.textContent||url).trim().slice(0,150),url});if(entries.length>10000)fail(400,'一次最多导入10000条')}}}
 return entries
}
const escape=(s:string)=>s.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;')
export function exportBookmarks(store:Store,actor:User){const cats=store.categories().filter(c=>!c.ownerId||c.ownerId===actor.id),links=store.links().filter(x=>x.ownerId===actor.id&&!x.deletedAt);function branch(parent:string|null):string{return cats.filter(c=>c.parentId===parent).map(c=>{const inner=branch(c.id),own=links.filter(x=>x.categoryId===c.id);return !own.length&&!inner?'':`<DT><H3>${escape(c.name)}</H3><DL><p>${own.map(x=>`<DT><A HREF="${escape(x.url)}">${escape(x.name)}</A></DT>`).join('')}${inner}</DL><p></DT>`}).join('')}return '<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">\n<TITLE>栖页书签</TITLE><H1>栖页书签</H1><DL><p>'+branch(null)+'</DL><p>'}
export function importBookmarks(store:Store,actor:User,input:Record<string,any>){
 const entries=parseBookmarks(input.html),max=store.settings().maxDepth
 const flattened=entries.filter(x=>x.path.length>max).map(x=>({name:x.name,from:x.path.join(' / '),to:x.path.slice(0,max).join(' / ')}))
 const categories=store.categories(),publicIds=new Set(categories.filter(c=>c.ownerId===null).map(c=>c.id))
 const visible=store.links().filter(x=>!x.deletedAt&&(x.ownerId===actor.id||x.public&&x.status!=='rejected'&&publicIds.has(x.categoryId)))
 const seen=new Set(visible.map(x=>x.url))
 const duplicates=entries.filter(x=>{const exists=seen.has(x.url);seen.add(x.url);return exists}).map(x=>({name:x.name,url:x.url}))
 if(input.preview)return {count:entries.length,flattened,duplicates}
 if(flattened.length&&!input.confirmFlatten)fail(409,'请确认层级压平',{flattened})
 if(duplicates.length&&!['skip','keep'].includes(input.duplicates))fail(409,'请选择重复处理方式',{duplicates})
 return store.transaction(()=>{
  let count=0,skipped=0
  const known=new Set(visible.map(x=>x.url)),categoryIndex=new Map(categories.filter(c=>c.ownerId===actor.id).map(c=>[JSON.stringify([c.parentId,c.name]),c.id]))
  const insertCategory=store.db.prepare('INSERT INTO categories(id,name,parent_id,owner_id,priority) VALUES(?,?,?,?,?)')
  const insertLink=store.db.prepare('INSERT INTO links VALUES(?,?,?,?)')
  for(const entry of entries){
   if(input.duplicates==='skip'&&known.has(entry.url)){skipped++;continue}
   let parentId:string|null=null
   for(const name of entry.path.slice(0,max)){
    const key=JSON.stringify([parentId,name]);let cid=categoryIndex.get(key)
    if(!cid){cid=randomUUID();insertCategory.run(cid,name,parentId,actor.id,100);categoryIndex.set(key,cid)}
    parentId=cid
   }
   const time=Date.now(),link={id:randomUUID(),ownerId:actor.id,categoryId:parentId!,name:entry.name||'未命名链接',url:entry.url,description:'',icon:'preset:globe',tags:[],public:false,status:'approved',priority:100,reason:'',deletedAt:null,createdAt:time,updatedAt:time,pinned:false,pinPriority:100}
   validateLinkFields(link);insertLink.run(link.id,actor.id,parentId,JSON.stringify(link));known.add(entry.url);count++
  }
  return {count,skipped}
 })
}
