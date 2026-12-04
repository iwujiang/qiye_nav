<script setup lang="ts">
import type { Category } from '../../shared/types';
import { formatDate } from '../composables/useQiye';
const props = defineProps<{
    categories: Category[];
    allCategories: Category[];
    linkCounts: Record<string, number>;
}>(), emit = defineEmits(['changed']), q = useQiye(), busy = ref(false);
const tree = computed(() => {
    const ids = new Set(props.categories.map(c => c.id)), children = new Map<string, Category[]>();
    for (const c of props.categories) {
        const key = c.parentId && ids.has(c.parentId) ? c.parentId : '';
        const group = children.get(key) || [];
        group.push(c);
        children.set(key, group);
    }
    function node(c: Category): any { const nested = (children.get(c.id) || []).map(node); return { ...c, children: nested, subcategories: nested.reduce((n, x) => n + 1 + x.subcategories, 0), links: (props.linkCounts[c.id] || 0) + nested.reduce((n, x) => n + x.links, 0) }; }
    return (children.get('') || []).map(node);
});
async function action(id: string, action: 'restore-group' | 'purge') {
    if (busy.value)
        return;
    busy.value = true;
    try {
        const preview = await q.api('categories/trash-preview', { id, action });
        await ElMessageBox.confirm((action === 'purge' ? '将彻底删除' : '将恢复') + '“' + preview.name + '”及 ' + preview.subcategories + ' 个子分类，涉及 ' + preview.links + ' 条链接。' + (action === 'purge' ? '删除后无法恢复。' : '会一并恢复已删除的父分类；在删除分类前单独删除的链接仍保留在回收站。'), action === 'purge' ? '彻底删除分类' : '恢复整组分类', { type: 'warning', confirmButtonText: action === 'purge' ? '确定彻底删除' : '确定恢复整组', cancelButtonText: '取消' });
        await q.api('categories/trash-action', { id, action });
        emit('changed');
        ElMessage.success(action === 'purge' ? '分类及其链接已彻底删除' : '分类及关联链接已恢复');
    }
    catch (e) {
        if (e !== 'cancel' && e !== 'close')
            ElMessage.error(q.error(e));
    }
    finally {
        busy.value = false;
    }
}
</script>
<template>
<div v-if="categories.length" class="setting-block">
<h3>已删除分类</h3>
<p class="muted">按分类树展示；链接数包含所有子分类，不受下方链接筛选影响。</p>
<ElTable :data="tree" row-key="id" :tree-props="{children:'children'}">
<ElTableColumn label="分类" min-width="190">
<template #default="{row:c}">
<span :title="categoryPath(c.id,allCategories)">{{c.name}}</span>
</template>
</ElTableColumn>
<ElTableColumn prop="subcategories" label="子分类数" width="100"/>
<ElTableColumn prop="links" label="链接数" width="90"/>
<ElTableColumn label="删除时间" min-width="150">
<template #default="{row:c}">{{formatDate(c.deletedAt)}}</template>
</ElTableColumn>
<ElTableColumn label="操作" min-width="170">
<template #default="{row:c}">
<ElButton link :disabled="busy" @click="action(c.id,'restore-group')">恢复整组</ElButton>
<ElButton link type="danger" :disabled="busy" @click="action(c.id,'purge')">彻底删除</ElButton>
</template>
</ElTableColumn>
</ElTable>
</div>
</template>
