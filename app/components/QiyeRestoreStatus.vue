<script setup lang="ts">
const emit = defineEmits(['finished']), q = useQiye(), stage = ref('系统正在恢复数据，请稍候'), progress = ref(0), total = ref(0), error = ref(''), finished = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined, disposed = false;
async function poll() {
    try {
        const { task } = await q.api<any>('restore/status');
        if (disposed)
            return;
        if (task) {
            stage.value = task.stage;
            error.value = task.error;
            total.value = task.total;
            progress.value = task.total ? Math.round(task.processed / task.total * 100) : 100;
        }
        if (task?.state === 'running') {
            timer = setTimeout(poll, 700);
            return;
        }
        try {
            await q.bootstrap();
            finished.value = true;
            if (!task || task.state === 'ready')
                emit('finished');
        }
        catch {
            timer = setTimeout(poll, 2000);
        }
    }
    catch {
        if (!disposed)
            timer = setTimeout(poll, 2000);
    }
}
onMounted(poll);
onBeforeUnmount(() => { disposed = true; clearTimeout(timer); });
</script>
<template>
<main class="restore-status-page">
<section class="panel">
<QiyeBrand small/>
<h2>{{stage}}</h2>
<ElProgress v-if="!finished" :percentage="progress" :indeterminate="!total" :show-text="!!total"/>
<ElAlert v-if="error" :title="error" type="error" :closable="false"/>
<p class="muted">恢复期间暂停数据操作。刷新页面后可继续查看进度。</p>
<ElButton v-if="finished" type="primary" @click="emit('finished')">{{q.user.value?'返回系统':'前往登录'}}</ElButton>
</section>
</main>
</template>
