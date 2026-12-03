<script setup lang="ts">
import type {Category} from '../../shared/types'
const props=defineProps<{modelValue:string;categories:Category[];excludeId?:string}>()
const emit=defineEmits<{ 'update:modelValue':[value:string] }>()
const options=computed(()=>{const decorate=(nodes:any[],blocked=false):any[]=>nodes.map(node=>{const disabled=blocked||node.id===props.excludeId;return {value:node.id,label:node.name+(node.ownerId?' 🔒':''),disabled,...(node.children.length?{children:decorate(node.children,disabled)}:{})}});return decorate(categoryTree(props.categories))})
function update(value:unknown){emit('update:modelValue',typeof value==='string'?value:'')}
</script>
<template><ElCascader :model-value="modelValue||undefined" :options="options" :props="{checkStrictly:true,emitPath:false,expandTrigger:'hover'}" filterable clearable @update:model-value="update"/></template>
