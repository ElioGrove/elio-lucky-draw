// pinia
import { createPinia } from 'pinia'
// pinia持久化
import piniaPluginPersist from 'pinia-plugin-persist'
import { createApp } from 'vue'
import svgIcon from '@/components/SvgIcon/index.vue'
import i18n from '@/locales/i18n'
// 路由
import router from '@/router'
import { usePersonConfig } from '@/store/personConfig'
import { savePersonConfig } from '@/utils/personStorage'
import App from './App.vue'
import './style.css'
import './style/style.scss'

async function bootstrap() {
  const app = createApp(App)
  const pinia = createPinia()
  pinia.use(piniaPluginPersist)

  app.component('svg-icon', svgIcon)
  app.use(router).use(pinia).use(i18n)

  // Hydrate large participant roster from IndexedDB (and migrate legacy localStorage) before mount.
  const personStore = usePersonConfig(pinia)
  await personStore.hydrateFromStorage()
  personStore.$subscribe(() => {
    void savePersonConfig(personStore.personConfig.allPersonList)
  })

  app.mount('#app')
}

void bootstrap()
