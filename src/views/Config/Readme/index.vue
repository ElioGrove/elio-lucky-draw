<script setup lang='ts'>
import markdownit from 'markdown-it'
import { computed } from 'vue'
import { buildVueDompurifyHTMLDirective } from 'vue-dompurify-html'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import guideEn from '../../../../public/readme-en.md?raw'
import guideZh from '../../../../public/readme-zhCn.md?raw'
import '@/style/markdown.css'

const vDompurifyHtml = buildVueDompurifyHTMLDirective()
const md = markdownit()
const { t, locale } = useI18n()
const router = useRouter()
const readmeHtml = computed(() => md.render(locale.value === 'en' ? guideEn : guideZh))

const quickSteps = [
  { titleKey: 'admin.readmeUi.step1Title', descKey: 'admin.readmeUi.step1Desc', path: '/config/person/all' },
  { titleKey: 'admin.readmeUi.step2Title', descKey: 'admin.readmeUi.step2Desc', path: '/config/prize' },
  { titleKey: 'admin.readmeUi.step3Title', descKey: 'admin.readmeUi.step3Desc', path: '/config/global/face' },
  { titleKey: 'admin.readmeUi.step4Title', descKey: 'admin.readmeUi.step4Desc', path: '/home' },
]
</script>

<template>
  <div class="config-page">
    <section class="config-section">
      <header class="config-section-header">
        <h2 class="config-section-title">
          {{ t('admin.readmeUi.quickStartTitle') }}
        </h2>
      </header>
      <div class="grid grid-cols-1 divide-y divide-zinc-100 sm:grid-cols-2 sm:divide-y-0 xl:grid-cols-4 xl:divide-x">
        <button
          v-for="step in quickSteps" :key="step.path" type="button"
          class="flex flex-col items-start p-4 text-left transition-colors hover:bg-zinc-50"
          @click="router.push(step.path)"
        >
          <strong class="text-sm font-medium text-zinc-900">{{ t(step.titleKey) }}</strong>
          <span class="mt-1.5 text-xs leading-5 text-zinc-500">{{ t(step.descKey) }}</span>
        </button>
      </div>
    </section>

    <section class="config-section">
      <header class="config-section-header">
        <h2 class="config-section-title">
          {{ t('admin.readmeUi.detailTitle') }}
        </h2>
      </header>
      <div class="config-section-body">
        <div v-dompurify-html="readmeHtml" class="admin-readme markdown-body mx-auto max-w-4xl" />
      </div>
    </section>
  </div>
</template>

<style scoped>
.admin-readme.markdown-body {
  width: 100%;
  color: inherit;
  background: transparent;
}
</style>
