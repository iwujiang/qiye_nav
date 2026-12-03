export default defineNuxtConfig({
  compatibilityDate: '2026-12-03',
  modules: ['@element-plus/nuxt'],
  elementPlus: { installMethods: ['ElMessage', 'ElMessageBox', 'ElNotification'] },
  css: ['~/assets/main.css'],
  devtools: { enabled: false },
  app: { head: { htmlAttrs: { lang: 'zh-CN' }, title: '栖页 · 让好网站，有处可栖', link: [{ rel: 'icon', type: 'image/svg+xml', href: '/logo.svg' }] } },
  nitro: { preset: 'node-server', externals: { external: ['node:sqlite'], inline: ['linkedom','css-select','css-what','domhandler','domutils','domelementtype','dom-serializer','entities','htmlparser2','html-escaper','boolbase','nth-check','uhyphen'] } },
  typescript: { strict: true },
})
