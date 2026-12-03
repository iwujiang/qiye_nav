import type { User, Settings, Preferences, Category, Link, Tag } from '../../shared/types'
export interface Snapshot { user: User | null; setupRequired: boolean; settings: Settings; preferences: Preferences; categories: Category[]; links: Link[]; tags: Tag[]; tagLibraries: Record<string, Tag[]> }
export function useQiye() {
 const user = useState<User | null>('user', () => null)
 const settings = useState<Settings>('settings', () => ({ name:'栖页',tagline:'让好网站，有处可栖',maxDepth:3,defaultTheme:'clean',defaultEngine:'local',engines:[] }))
 const preferences = useState<Preferences>('preferences', () => ({theme:'clean',primary:'#2F6B3B',card:'bookmark',engine:'local'}))
 const unread=useState('unread',()=>0)
 const setupRequired=useState('setupRequired',()=>false)
 const request=useRequestFetch()
 async function bootstrap(){const data=await request<any>('/api/bootstrap');user.value=data.user;settings.value=data.settings;preferences.value=data.preferences;setupRequired.value=data.setupRequired;unread.value=data.unreadCount||0;return data}
 async function api<T=any>(path:string,body?:unknown){return await $fetch<T>('/api/'+path,body===undefined?{}:{method:'POST',body:body as any})}
 async function logout(){await api('auth/logout',{});await bootstrap();await navigateTo('/')}
 function error(e:any){return e?.data?.message||e?.data?.data?.message||e?.message||'操作失败'}
 return {user,settings,preferences,setupRequired,unread,bootstrap,api,logout,error,request}
}
export function categoryPath(id:string,categories:Category[]):string {const parts:string[]=[],seen=new Set<string>();let c=categories.find(x=>x.id===id);while(c&&!seen.has(c.id)){seen.add(c.id);parts.unshift(c.name);c=categories.find(x=>x.id===c!.parentId)}return parts.join(' / ')}
export function categoryTree(categories:Category[],allowed?:Set<string>):any[]{return categories.filter(c=>!c.parentId).sort((a,b)=>a.priority-b.priority).map(c=>node(c)).filter(Boolean);function node(c:Category):any{const children=categories.filter(x=>x.parentId===c.id).sort((a,b)=>a.priority-b.priority).map(node).filter(Boolean);if(allowed&&!allowed.has(c.id)&&!children.length)return null;return {...c,label:c.name,children}}}

export function formatDate(value:number):string{return new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).format(value)}
