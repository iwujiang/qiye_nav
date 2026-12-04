<script setup lang="ts">
import { reactive, ref, onMounted } from 'vue';
import { formatDate } from '../composables/useQiye';
const q = useQiye(), backupTab = ref('backup');
const { backupCounts, restoreConfirmed, restoreStage, restoreError, restoreBusy, restoreFilename, progress, indeterminate, chooseBackup, restore } = useRestore();
const webdav = ref({ url: '', directory: 'qiye-backups', username: '', password: '', hasPassword: false, autoEnabled: false, backupDays: 1, lastAutoBackup: null as null | {
        startedAt: number;
        status: string;
        filename: string;
        error: string;
    } }), webdavBusy = ref(false), webdavFilename = ref('');
onMounted(async () => { try {
    Object.assign(webdav.value, await q.api('admin/webdav'), { password: '' });
}
catch (e) {
    ElMessage.error(q.error(e));
} });
async function webdavAction(action: 'save' | 'test' | 'backup') { if (webdavBusy.value)
    return; webdavBusy.value = true; try {
    const saved = await q.api('admin/webdav', { url: webdav.value.url, directory: webdav.value.directory, username: webdav.value.username, password: webdav.value.password, autoEnabled: webdav.value.autoEnabled, backupDays: webdav.value.backupDays });
    Object.assign(webdav.value, saved, { password: '' });
    if (action === 'test') {
        await q.api('admin/webdav/test', {});
        ElMessage.success('WebDAV 连接成功');
    }
    else if (action === 'backup') {
        const result = await q.api('admin/webdav/backup', {});
        webdavFilename.value = result.filename;
        ElMessage.success('备份已上传到 WebDAV');
    }
    else
        ElMessage.success('WebDAV 配置已保存');
}
catch (e) {
    ElMessage.error(q.error(e));
}
finally {
    webdavBusy.value = false;
} }
</script>
<template>
<section class="panel">
<ElTabs v-model="backupTab">
<ElTabPane label="备份" name="backup">
<ElAlert title="备份含用户密码哈希和私有数据，请安全保管。" type="warning" :closable="false"/>
<div class="setting-block">
<h3>手动备份</h3>
<a href="/api/admin/backup" download>
<ElButton type="primary">导出完整备份</ElButton>
</a>
</div>
<div class="setting-block">
<h3>WebDAV 备份</h3>
<p class="muted">服务器地址与备份目录分开填写，备份目录相对于服务器地址；上传时自动创建目录。备份为完整 JSON 文件，可下载后通过“恢复”页签中的“上传恢复”还原。</p>
<ElForm label-position="top" class="settings-form" @submit.prevent="webdavAction('save')">
<ElFormItem label="WebDAV 服务器地址">
<ElInput v-model="webdav.url" placeholder="https://dav.example.com/dav/" :disabled="webdavBusy"/>
</ElFormItem>
<ElFormItem label="备份目录">
<ElInput v-model="webdav.directory" placeholder="留空默认 qiye-backups" :disabled="webdavBusy"/>
</ElFormItem>
<ElFormItem label="用户名">
<ElInput v-model="webdav.username" autocomplete="off" :disabled="webdavBusy"/>
</ElFormItem>
<ElFormItem label="密码 / 应用密码">
<ElInput v-model="webdav.password" type="password" show-password autocomplete="new-password" :placeholder="webdav.hasPassword?'已保存，留空保留原密码':'填写 WebDAV 密码或应用密码'" :disabled="webdavBusy"/>
</ElFormItem>
<ElFormItem label="自动备份">
<ElSwitch v-model="webdav.autoEnabled" :disabled="webdavBusy" active-text="开启" inactive-text="关闭"/>
</ElFormItem>
<ElFormItem label="备份频率">
<div class="backup-interval">
<span>每</span>
<ElInputNumber v-model="webdav.backupDays" :min="1" :max="365" :precision="0" :disabled="webdavBusy||!webdav.autoEnabled"/>
<span>天备份一次</span>
</div>
</ElFormItem>
<ElFormItem label="备份时间">
<span>北京时间 01:00</span>
</ElFormItem>
<p class="field-help">保存并开启后，首次在下一个凌晨1:00备份，之后每隔指定天数执行。服务需保持运行；错过时补最近一次，失败后每隔5分钟重试，最多3次。</p>
<p v-if="webdav.lastAutoBackup" class="field-help">最近自动备份：{{formatDate(webdav.lastAutoBackup.startedAt)}} · {{webdav.lastAutoBackup.status==='completed'?'成功':webdav.lastAutoBackup.status==='running'?'进行中':'失败'}} {{webdav.lastAutoBackup.error||webdav.lastAutoBackup.filename}}</p>
<div class="setting-footer">
<ElButton native-type="submit" :disabled="webdavBusy">保存配置</ElButton>
<ElButton :disabled="webdavBusy" @click="webdavAction('test')">测试连接</ElButton>
<ElButton type="primary" :loading="webdavBusy" @click="webdavAction('backup')">立即备份到 WebDAV</ElButton>
</div>
</ElForm>
<p v-if="webdavFilename" class="field-help">最近上传：{{webdavFilename}}</p>
</div>
</ElTabPane>
<ElTabPane label="恢复" name="restore">
<ElAlert title="恢复将覆盖全站数据并退出所有会话，请先导出当前备份。" type="warning" :closable="false"/>
<div class="setting-block">
<h3>上传备份并校验</h3>
<p class="muted">上传后仅校验文件并预览影响范围。勾选确认项并点击“确定恢复”后，才会覆盖现有数据。</p>
<label class="upload-zone">选择栖页 JSON 备份<input type="file" accept=".json" :disabled="restoreBusy" @change="chooseBackup">
</label>
<div v-if="restoreFilename" class="field-help">已选择：{{restoreFilename}}</div>
<div v-if="restoreStage" class="setting-block" role="status" aria-live="polite" :aria-busy="restoreBusy">
<p>{{restoreStage}}</p>
<ElProgress v-if="restoreBusy" :percentage="progress" :indeterminate="indeterminate" :show-text="!indeterminate"/>
<p v-if="restoreBusy" class="field-help">大文件处理可能需要一些时间，请耐心等待。</p>
</div>
<ElAlert v-if="restoreError" :title="restoreError" type="error" :closable="false" show-icon/>
<template v-if="backupCounts">
<h3>恢复影响预览</h3>
<ElDescriptions :column="2" border>
<ElDescriptionsItem v-for="(n,t) in backupCounts.counts" :key="t" :label="String(t)">{{n}} 条</ElDescriptionsItem>
</ElDescriptions>
<ElCheckbox v-model="restoreConfirmed" :disabled="restoreBusy">我理解恢复将覆盖现有数据，并已保存当前备份</ElCheckbox>
</template>
<p>
<ElButton type="danger" :disabled="!backupCounts||!restoreConfirmed||restoreBusy" :loading="restoreBusy" @click="restore">确定恢复</ElButton>
</p>
</div>
</ElTabPane>
</ElTabs>
</section>
</template>
