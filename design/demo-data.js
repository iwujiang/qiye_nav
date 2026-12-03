window.qiyeDefaults=[
{group:'开发工具',name:'GitHub',url:'https://github.com',icon:'G',desc:'代码托管、开源项目与灵感的交汇处。',tags:'开发 开源',pin:true},
{group:'开发工具',name:'MDN Web Docs',url:'https://developer.mozilla.org/zh-CN/',icon:'M',desc:'从基础概念到 Web 标准，随时查阅。',tags:'文档 前端'},
{group:'开发工具',name:'本地开发环境',url:'http://localhost:3000',icon:'L',desc:'自己的项目，自己的工作节奏。',tags:'开发 本地',private:true,pin:true},
{group:'前端资源',name:'CSS-Tricks',url:'https://css-tricks.com',icon:'C',desc:'探索布局、样式与界面的更多可能。',tags:'CSS 前端'},
{group:'设计灵感',name:'Figma',url:'https://www.figma.com',icon:'F',desc:'让想法从草图走向可体验的界面。',tags:'设计 协作',pin:true},
{group:'设计灵感',name:'Dribbble',url:'https://dribbble.com',icon:'D',desc:'',tags:'灵感 设计'},
{group:'我的项目',name:'栖页 · 项目仓库',url:'https://github.com',icon:'栖',desc:'让零散收藏，慢慢成为自己的网络空间。',tags:'项目 导航',private:true},
{group:'效率生活',name:'Notion',url:'https://www.notion.so',icon:'N',desc:'记录、整理，把思考连接起来。',tags:'笔记 效率'},
{group:'效率生活',name:'个人阅读清单',url:'https://example.com/reading',icon:'R',desc:'留给周末和安静时刻的待读内容。',tags:'阅读 收藏',private:true}];
window.qiyeDefaults.forEach(x=>x.owner=x.private||x.name==='GitHub'?'me':'friend');
window.qiyeRead=function(){try{const v=JSON.parse(localStorage.getItem('qiye-demo-data'));if(Array.isArray(v))return v.map(x=>({...x,owner:x.owner||(x.private||x.name==='GitHub'?'me':'friend')}))}catch{}return structuredClone(window.qiyeDefaults)};
window.qiyeEscape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

window.qiyePreferenceKey=function(guest=false){let id='me';try{id=localStorage.getItem('qiye-demo-user')||'me'}catch{}return 'qiye-personal-theme:'+ (guest?'guest':id)};

window.qiyePriority=x=>Number.isFinite(Number(x.priority))?Number(x.priority):100;
window.qiyeLinkCompare=(a,b)=>Number(!!a.private)-Number(!!b.private)||qiyePriority(a)-qiyePriority(b);

window.qiyeResetPriorities=function(source,{admin=false,category='',owner='me'}={}){const next=structuredClone(source),groups=new Map();source.forEach((x,i)=>{if(x.deleted||(category&&x.group!==category)||(!admin&&(x.owner!==owner||!x.private)))return;if(!groups.has(x.group))groups.set(x.group,[]);groups.get(x.group).push({x,i})});let count=0;for(const entries of groups.values()){entries.sort((a,b)=>qiyeLinkCompare(a.x,b.x));entries.forEach(({i},index)=>{next[i].priority=100+index;count++})}return {rows:next,count,categories:groups.size}};

window.qiyeApplyPersonalColor=function(color){if(!/^#[0-9a-f]{6}$/i.test(color))color='#2F6B3B';document.documentElement.style.setProperty('--personal-primary',color);document.body.style.setProperty('--accent',color)};
