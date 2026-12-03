<script setup lang="ts">
import { ArrowDown, Bell, User, SwitchButton, Setting, House } from '@element-plus/icons-vue'

defineProps<{ showManagement?: boolean; showHome?: boolean }>()
const { user, logout, unread } = useQiye()
const expanded = ref(false)
</script>

<template>
  <div class="user-actions">
    <ElDropdown v-if="user" trigger="hover" @visible-change="expanded = $event">
      <button class="user-button" type="button" aria-label="用户名菜单" aria-haspopup="menu" :aria-expanded="expanded">
        <ElBadge :is-dot="unread > 0" :hidden="!unread">
          <ElAvatar :size="32" src="/avatar-default.svg" alt="用户头像">
            <ElIcon><User /></ElIcon>
          </ElAvatar>
        </ElBadge>
        <span class="user-name">{{ user.nickname || user.username }}</span>
        <ElIcon class="chevron" :class="{ 'is-open': expanded }" aria-hidden="true"><ArrowDown /></ElIcon>
      </button>
      <template #dropdown>
        <ElDropdownMenu>
          <ElDropdownItem v-if="showHome" :icon="House" @click="navigateTo('/')">返回主页</ElDropdownItem>
          <ElDropdownItem v-if="showManagement" :icon="Setting" @click="navigateTo('/manage')">管理中心</ElDropdownItem>
          <ElDropdownItem :icon="Bell" @click="navigateTo('/manage?view=notifications')">
            <ElBadge :value="unread" :hidden="!unread">通知</ElBadge>
          </ElDropdownItem>
          <ElDropdownItem :icon="User" @click="navigateTo('/manage?view=account')">账号管理</ElDropdownItem>
          <ElDropdownItem :icon="SwitchButton" divided @click="logout">退出登录</ElDropdownItem>
        </ElDropdownMenu>
      </template>
    </ElDropdown>
    <ElButton v-else type="primary" plain @click="navigateTo('/login')">登录 / 注册</ElButton>
  </div>
</template>
