<script setup lang="ts">
import type {Component} from 'vue'
import {Collection,PriceTag,Brush,Sort,Delete,DataAnalysis,DocumentChecked,User,Setting,FolderOpened} from '@element-plus/icons-vue'
import type {Snapshot} from '../composables/useQiye'
const q=useQiye(),route=useRoute()
if(!q.user.value)await navigateTo('/login')
if(q.user.value?.mustChangePassword)await navigateTo('/login?mode=password')
const admin=computed(()=>route.query.scope==='admin'&&q.user.value?.role==='admin'),view=computed(()=>String(route.query.view||(admin.value?'overview':'links')))
type MenuItem=[string,string,Component]
const personalMenus:MenuItem[]=[['links','网站管理',Collection],['tags','标签管理',PriceTag],['appearance','风格设置',Brush],['transfer','导入导出',Sort],['trash','回收站',Delete]]
const adminMenus:MenuItem[]=[['overview','全站总览',DataAnalysis],['links','网站管理',Collection],['review','投稿审核',DocumentChecked],['users','用户管理',User],['site','系统设置',Setting],['backup','备份恢复',FolderOpened],['trash','回收站',Delete]]
watch([admin,view],()=>{const allowed=(admin.value?adminMenus:personalMenus).map(m=>m[0]);if(!allowed.includes(view.value)&&!['notifications','account'].includes(view.value))navigateTo('/manage')},{immediate:true})
const title=computed(()=>view.value==='account'?'账号管理':view.value==='notifications'?'通知':(admin.value?adminMenus:personalMenus).find(m=>m[0]===view.value)?.[1]||'管理中心')
const {data,error,refresh}=await useFetch<Snapshot>('/api/snapshot',{query:computed(()=>({scope:admin.value?'admin':'personal',summary:['links','review','trash'].includes(view.value)}))})
const mobile=ref(false)
function href(scope:string,v:string){return '/manage?scope='+scope+'&view='+v}
async function changed(){await refresh();await q.bootstrap()}
</script>
<template><div v-if="q.user.value" class="manage-shell"><aside class="manage-sidebar" :class="{mobileOpen:mobile}"><div class="manage-brand"><QiyeBrand small/><small>管理中心</small></div><nav><p class="menu-label">个人空间</p><NuxtLink v-for="m in personalMenus" :key="m[0]" :to="href('personal',m[0]!)" :class="{active:!admin&&view===m[0]}" @click="mobile=false"><ElIcon class="manage-menu-icon" aria-hidden="true"><component :is="m[2]"/></ElIcon>{{m[1]}}</NuxtLink><template v-if="q.user.value.role==='admin'"><p class="menu-label">全站管理</p><NuxtLink v-for="m in adminMenus" :key="m[0]" :to="href('admin',m[0]!)" :class="{active:admin&&view===m[0]}" @click="mobile=false"><ElIcon class="manage-menu-icon" aria-hidden="true"><component :is="m[2]"/></ElIcon>{{m[1]}}</NuxtLink></template></nav></aside><main class="manage-main"><header class="topbar"><div class="breadcrumb"><ElButton class="mobile-only" text @click="mobile=!mobile">菜单</ElButton><span>{{admin?'全站管理':'个人空间'}}</span><span>/</span><strong>{{title}}</strong></div><QiyeUserMenu show-home/></header><div class="manage-scroll"><div class="manage-content"><h1>{{title}}</h1><p class="page-subtitle">{{view==='links'?'管理链接与分类，让常用内容井然有序。':admin?'全站管理，仅管理员可访问。':'属于你自己的网络空间。'}}</p><ElAlert v-if="error" :title="q.error(error)" type="error" :closable="false"/><template v-if="data"><QiyeContentManager v-if="['links','review','trash'].includes(view)" :key="(admin?'admin':'personal')+view" :snapshot="data" :admin="admin" :mode="view==='links'?undefined:view" @refresh="changed"/><QiyeManagePanels v-else :key="(admin?'admin':'personal')+view" :view="view" :snapshot="data" @refresh="changed"/></template></div></div></main></div></template>
