<script setup lang="ts">
import type {Link} from '../../shared/types'
defineProps<{link:Link;hidePrivateIcon?:boolean}>()
</script>
<template><a class="link-card" :href="link.url" target="_blank" rel="noopener noreferrer"><QiyeIcon :value="link.icon"/><div class="card-copy"><div class="card-title"><strong>{{link.name}}</strong><span v-if="!hidePrivateIcon&&(!link.public||link.status==='rejected')" class="private-mark" title="私有">🔒</span></div><p v-if="link.description">{{link.description}}</p><div class="card-tags"><span v-for="tag in link.tags.slice(0,3)" :key="tag">{{tag}}</span></div></div></a></template>
