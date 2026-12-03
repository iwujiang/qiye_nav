window.qiyeSelectedCategory='';
window.qiyeContentLayout=function(view,admin,notify,refresh){
 const esc=qiyeEscape,list=qiyeCategories();
 if(window.qiyeSelectedCategory&&!list.some(c=>c.name===window.qiyeSelectedCategory))window.qiyeSelectedCategory='';
 const table=view.querySelector('.table-wrap');if(!table)return;
 const panel=table.closest('.panel'),layout=document.createElement('div');layout.className='content-layout';panel.before(layout);
 const sidebar=document.createElement('div');sidebar.className='content-categories';layout.append(sidebar,panel);
 // 分类树仅承担管理，筛选统一放入链接工具栏。
 for(const kind of (admin?['public']:['personal'])){
  const box=document.createElement('div');sidebar.append(box);qiyeCategoryPage(box,kind,notify,refresh);box.querySelector('#add-category').id='add-'+kind;
 }
 const heading=document.createElement('div');heading.className='selected-heading';panel.prepend(heading);
 const toolbar=panel.querySelector('.toolbar');toolbar.classList.add('link-toolbar');
 const field=document.createElement('label');field.className='category-filter';field.innerHTML='<span>分类筛选</span><select id="content-category-filter"><option value="">全部分类</option>'+qiyeCategoryFlat(list).map(c=>'<option value="'+esc(c.name)+'">'+esc(qiyeCategoryPath(c.name,list))+(c.kind==='personal'?' 🔒 私有':'')+'</option>').join('')+'</select>';
 const reset=document.createElement('button');reset.type='button';reset.textContent='重置优先级';reset.title=admin?'按分类保持当前顺序，从 100 开始逐个加 1；不包含回收站':'重置自己私有链接的优先级；公共链接排序由管理员维护';const add=toolbar.querySelector('[data-act="add"]');if(add)add.after(reset);else toolbar.append(reset);reset.onclick=()=>{const source=qiyeRead(),result=qiyeResetPriorities(source,{admin,category:window.qiyeSelectedCategory});if(!result.count){notify('当前范围没有可重置优先级的链接');return}const range=window.qiyeSelectedCategory?'分类“'+window.qiyeSelectedCategory+'”':'全部分类';if(!confirm('重置'+range+'中 '+result.categories+' 个分类、'+result.count+' 条链接的优先级？每个分类保持当前顺序，依次设为 100、101、102……。'+(admin?'':'仅处理自己的私有链接，公共排序保持不变。')+'不受搜索关键词限制，不包含回收站。'))return;try{localStorage.setItem('qiye-demo-data',JSON.stringify(result.rows));window.dispatchEvent(new Event('storage'));notify('已按分类重置优先级，顺序保持不变')}catch{notify('保存失败，请检查浏览器存储权限')}};
 const search=toolbar.querySelector('input[type=search]');if(search)search.after(field);else toolbar.prepend(field);
 const filter=field.querySelector('select');filter.value=window.qiyeSelectedCategory;
 function select(name){
  window.qiyeSelectedCategory=name;filter.value=name;
  heading.textContent=name?qiyeCategoryPath(name,list)+(list.find(c=>c.name===name)?.kind==='personal'?' 🔒 私有':''):'全部链接';
  let shown=0;const dataRows=table.querySelectorAll('tbody tr[data-group]');
  for(const tr of dataRows){tr.hidden=!!name&&tr.dataset.group!==name;if(!tr.hidden)shown++}
  const placeholder=table.querySelector('tbody tr:not([data-group])');if(placeholder)placeholder.hidden=!shown;
  table.querySelector('.category-empty')?.remove();
  if(!shown){const empty=document.createElement('p');empty.className='category-empty muted';empty.textContent='当前筛选下没有匹配链接，可添加新链接或切换分类。';table.append(empty)}
 }
 filter.onchange=()=>select(filter.value);select(window.qiyeSelectedCategory);
};
