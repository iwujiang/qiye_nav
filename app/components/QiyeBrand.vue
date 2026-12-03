<script setup lang="ts">
defineProps<{small?:boolean}>()
const {settings}=useQiye()
</script>
<template><NuxtLink class="brand" to="/"><img src="/logo.svg" alt=""><span><strong>{{settings.name}}</strong><small v-if="!small">{{settings.tagline.replace(/^让好网站，有处可栖。$/, '让好网站，有处可栖')}}</small></span></NuxtLink></template>
