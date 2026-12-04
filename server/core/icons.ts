import { Store, fail } from './store.ts'
import type { User } from '../../shared/types.ts'
import { websiteIcon } from './metadata.ts'
export async function refreshIcons(store:Store,actor:User,ids:unknown,fetchIcon=websiteIcon,personal=false){
 if(store.maintenance)return {updated:0,kept:Array.isArray(ids)?ids.length:0}
 const revision=store.revision
 if(!personal)store.requireAdmin(actor)
 if(!Array.isArray(ids)||!ids.length||ids.length>5||ids.some(id=>typeof id!=='string'))fail(400,'每批请选择1至5条链接')
 if(personal&&store.links().some(x=>ids.includes(x.id)&&x.ownerId!==actor.id))fail(403,'只能更新自己的链接图标')
 const targets=store.links().filter(x=>ids.includes(x.id)&&!x.deletedAt)
 let updated=0,kept=ids.length-targets.length
 await Promise.all(targets.map(async target=>{
  let icon='';try{icon=await fetchIcon(target.url)}catch{}
  const current=store.links().find(x=>x.id===target.id)
  if(store.maintenance||store.revision!==revision||!current||current.deletedAt||current.url!==target.url||personal&&current.ownerId!==actor.id){kept++;return}
  if(!icon||!/^https?:\/\//i.test(icon)){
   icon=''
   if(!current.icon?.trim())try{const url=new URL(current.url);if(['http:','https:'].includes(url.protocol))icon=new URL('/favicon.ico',url).href}catch{}
  }
  if(!icon){kept++;return}
  store.writeLink({...current,icon,updatedAt:Date.now()});updated++
 }))
 return {updated,kept}
}
