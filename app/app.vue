<script setup lang="ts">
import zhCn from 'element-plus/es/locale/lang/zh-cn.mjs'
const { bootstrap, preferences, settings }=useQiye()
await bootstrap()
useHead(()=>({title:settings.value.name+' · '+settings.value.tagline.replace(/^让好网站，有处可栖。$/, '让好网站，有处可栖'),bodyAttrs:{'data-theme':preferences.value.theme,'data-card':preferences.value.card,style:`--primary:${preferences.value.primary};--el-color-primary:${preferences.value.primary};--el-color-primary-light-3:color-mix(in srgb,${preferences.value.primary} 70%,white);--el-color-primary-light-5:color-mix(in srgb,${preferences.value.primary} 50%,white);--el-color-primary-light-9:color-mix(in srgb,${preferences.value.primary} 10%,white)`}}))
</script>
<template><ElConfigProvider :locale="zhCn"><NuxtPage /></ElConfigProvider></template>
