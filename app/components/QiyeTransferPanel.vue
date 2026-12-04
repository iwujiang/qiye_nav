<script setup lang="ts">
const q = useQiye(), emit = defineEmits(['refresh']), loading = ref(false), stage = ref('');
const importHtml = ref(''), importPreview = ref<any>(null), flattenConfirmed = ref(false), duplicateMode = ref('skip'), importResult = ref<any>(null);
async function chooseBookmarks(e: Event) {
    const input = e.target as HTMLInputElement, f = input.files?.[0];
    if (!f || loading.value)
        return;
    importPreview.value = null;
    importResult.value = null;
    flattenConfirmed.value = false;
    if (f.size > 5 * 1024 * 1024) {
        input.value = '';
        return ElMessage.warning('文件应小于5MB');
    }
    loading.value = true;
    stage.value = '正在读取书签文件';
    try {
        importHtml.value = await f.text();
        stage.value = '正在上传并解析分类、检查重复链接';
        await nextTick();
        importPreview.value = await q.api('bookmarks/import', { html: importHtml.value, preview: true });
        ElMessage.success('已解析，确认后才导入');
    }
    catch (e) {
        ElMessage.error(q.error(e));
    }
    finally {
        loading.value = false;
        stage.value = '';
        input.value = '';
    }
}
async function executeImport() {
    if (loading.value || !importPreview.value)
        return;
    if (importPreview.value.flattened.length && !flattenConfirmed.value)
        return ElMessage.warning('请确认层级压平');
    loading.value = true;
    stage.value = '正在批量保存分类和链接，请稍候';
    try {
        importResult.value = await q.api('bookmarks/import', { html: importHtml.value, confirmFlatten: flattenConfirmed.value, duplicates: duplicateMode.value });
        importPreview.value = null;
        emit('refresh');
        ElMessage.success('书签已导入为私有收藏');
    }
    catch (e) {
        ElMessage.error(q.error(e));
    }
    finally {
        loading.value = false;
        stage.value = '';
    }
}
</script>
<template>
<section class="panel">
<div v-if="loading" role="status" aria-live="polite">
<p>{{stage}}</p>
<ElProgress :percentage="100" indeterminate :show-text="false"/>
</div>
<h2>浏览器书签导入</h2>
<ElSteps :active="importResult?3:importPreview?1:0" simple class="import-steps">
<ElStep title="选择文件"/>
<ElStep title="预览确认"/>
<ElStep title="导入完成"/>
</ElSteps>
<label class="upload-zone">选择 HTML 书签文件<input type="file" accept=".html,.htm" :disabled="loading" @change="chooseBookmarks">
</label>
<p class="muted">全部导入为个人私有收藏。超层级时压平前需再次确认。</p>
<template v-if="importPreview">
<ElAlert :title="'解析到 '+importPreview.count+' 条链接'" type="success" :closable="false"/>
<template v-if="importPreview.flattened.length">
<h3>层级压平预览</h3>
<ElTable :data="importPreview.flattened.slice(0,30)">
<ElTableColumn prop="from" label="原分类路径"/>
<ElTableColumn prop="to" label="压平后路径"/>
</ElTable>
<ElCheckbox v-model="flattenConfirmed">我确认以上层级调整，允许压平导入</ElCheckbox>
</template>
<template v-if="importPreview.duplicates.length">
<h3>重复链接（{{importPreview.duplicates.length}}）</h3>
<ElTable :data="importPreview.duplicates.slice(0,20)">
<ElTableColumn prop="name" label="名称"/>
<ElTableColumn prop="url" label="网址"/>
</ElTable>
<ElRadioGroup v-model="duplicateMode">
<ElRadio value="skip">跳过重复</ElRadio>
<ElRadio value="keep">仍然导入</ElRadio>
</ElRadioGroup>
</template>
<div class="setting-footer">
<ElButton @click="importPreview=null">取消</ElButton>
<ElButton type="primary" :loading="loading" @click="executeImport">确认导入</ElButton>
</div>
</template>
<ElResult v-if="importResult" icon="success" title="导入完成" :sub-title="'已导入 '+importResult.count+' 条，跳过 '+importResult.skipped+' 条'"/>
<ElDivider/>
<h2>导出自己的书签</h2>
<p class="muted">导出未删除的个人链接，保留分类层级。</p>
<a href="/api/bookmarks/export" download>
<ElButton>导出 HTML 书签</ElButton>
</a>
</section>
</template>
