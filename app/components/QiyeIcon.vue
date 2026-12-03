<script setup lang="ts">
const props=defineProps<{value?:string}>()
const failed=ref(false)
watch(()=>props.value,()=>failed.value=false)
const presets:Record<string,string>={globe:'◎',code:'⌘',book:'▤',tool:'⚙',design:'◈',star:'★',folder:'▣',link:'↗'}
</script>
<template><span class="site-icon"><img v-if="value?.startsWith('http')&&!failed" :src="value" alt="" referrerpolicy="no-referrer" loading="lazy" @error="failed=true"><span v-else>{{value?.startsWith('preset:')?presets[value.slice(7)]||'◎':'◎'}}</span></span></template>
