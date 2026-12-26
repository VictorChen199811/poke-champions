<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

const { t, locale } = useI18n()

const siteName = 'Poké Champions'
const siteUrl = 'https://victorpoke-champions.com'
const contactEmail = 'lujiang.scout@gmail.com'
// ISO 日期，依網站語系格式化（原本寫死中文，英文、日文頁也顯示中文）
const LAST_UPDATED = '2026-12-27'
const lastUpdated = computed(() =>
  new Intl.DateTimeFormat(locale.value, { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${LAST_UPDATED}T00:00:00Z`)),
)
</script>

<template>
  <div class="privacy-page container">
    <section class="hero-section">
      <div class="hero-badge">
        <span translate="no" class="material-symbols-rounded" aria-hidden="true">shield</span>
      </div>
      <h1>{{ t('privacy.title') }}</h1>
      <p class="hero-subtitle">{{ t('privacy.lastUpdated', { date: lastUpdated }) }}</p>
    </section>

    <section class="policy-card">
      <article class="policy-section">
        <h2><span translate="no" class="material-symbols-rounded" aria-hidden="true">info</span>{{ t('privacy.overview') }}</h2>
        <p>{{ t('privacy.overviewText', { siteName, siteUrl }) }}</p>
      </article>

      <article class="policy-section">
        <h2><span translate="no" class="material-symbols-rounded" aria-hidden="true">storage</span>{{ t('privacy.dataCollection') }}</h2>
        <p>{{ t('privacy.dataCollectionText1') }}</p>
        <ul>
          <li>{{ t('privacy.dataItems.browser') }}</li>
          <li>{{ t('privacy.dataItems.device') }}</li>
          <li>{{ t('privacy.dataItems.pages') }}</li>
          <li>{{ t('privacy.dataItems.ip') }}</li>
        </ul>
        <p>{{ t('privacy.dataCollectionLogin') }}</p>
        <p>{{ t('privacy.dataCollectionShare') }}</p>
        <p>{{ t('privacy.dataCollectionBattles') }}</p>
        <p>{{ t('privacy.dataCollectionText2') }}</p>
      </article>

      <article class="policy-section">
        <h2><span translate="no" class="material-symbols-rounded" aria-hidden="true">public</span>{{ t('privacy.sharing') }}</h2>
        <ul>
          <li>{{ t('privacy.sharingItems.public') }}</li>
          <li>{{ t('privacy.sharingItems.unlisted') }}</li>
          <li>{{ t('privacy.sharingItems.owner') }}</li>
        </ul>
      </article>

      <article class="policy-section">
        <h2><span translate="no" class="material-symbols-rounded" aria-hidden="true">cookie</span>{{ t('privacy.cookies') }}</h2>
        <p>{{ t('privacy.cookiesText1') }}</p>
        <p>{{ t('privacy.cookiesText2') }}</p>
      </article>

      <article class="policy-section">
        <h2><span translate="no" class="material-symbols-rounded" aria-hidden="true">ads_click</span>{{ t('privacy.ads') }}</h2>
        <p>{{ t('privacy.adsText1') }}</p>
        <ul>
          <li>{{ t('privacy.thirdPartyItems.ga') }}</li>
          <li>{{ t('privacy.thirdPartyItems.adsense') }}</li>
          <li>{{ t('privacy.thirdPartyItems.firebase') }}</li>
          <li>{{ t('privacy.thirdPartyItems.gcp') }}</li>
        </ul>
        <i18n-t keypath="privacy.adsText2" tag="p">
          <template #link>
            <a href="https://adssettings.google.com" target="_blank" rel="noopener noreferrer">{{ t('privacy.adsSettingsLink') }}</a>
          </template>
        </i18n-t>
      </article>

      <article class="policy-section">
        <h2><span translate="no" class="material-symbols-rounded" aria-hidden="true">delete</span>{{ t('privacy.retention') }}</h2>
        <p>{{ t('privacy.retentionTeams') }}</p>
        <p>{{ t('privacy.retentionAccount') }}</p>
      </article>

      <article class="policy-section">
        <h2><span translate="no" class="material-symbols-rounded" aria-hidden="true">link</span>{{ t('privacy.externalLinks') }}</h2>
        <p>{{ t('privacy.externalLinksText') }}</p>
      </article>

      <article class="policy-section">
        <h2><span translate="no" class="material-symbols-rounded" aria-hidden="true">child_care</span>{{ t('privacy.children') }}</h2>
        <p>{{ t('privacy.childrenText') }}</p>
      </article>

      <article class="policy-section">
        <h2><span translate="no" class="material-symbols-rounded" aria-hidden="true">edit_note</span>{{ t('privacy.changes') }}</h2>
        <p>{{ t('privacy.changesText') }}</p>
      </article>

      <article class="policy-section">
        <h2><span translate="no" class="material-symbols-rounded" aria-hidden="true">mail</span>{{ t('privacy.contact') }}</h2>
        <p>{{ t('privacy.contactText') }} <a class="contact-link" :href="'mailto:' + contactEmail">{{ contactEmail }}</a></p>
      </article>
    </section>
  </div>
</template>

<style scoped>
.contact-link {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  text-decoration: underline;
}
.privacy-page {
  max-width: 800px;
  display: flex;
  flex-direction: column;
  gap: 32px;
}

.hero-section {
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}

.hero-badge {
  width: 64px;
  height: 64px;
  border-radius: var(--radius-xl);
  background: var(--accent-soft);
  display: flex;
  align-items: center;
  justify-content: center;
}

.hero-badge .material-symbols-rounded {
  font-size: 32px;
  color: var(--accent-text);
}

.hero-section h1 {
  font-size: var(--fs-2xl);
  font-weight: 800;
  letter-spacing: -0.03em;
}

.hero-subtitle {
  color: var(--text-muted);
  font-size: var(--fs-sm);
}

.policy-card {
  background: var(--bg-glass);
  border: 1px solid var(--border);
  border-radius: var(--radius-xl);
  padding: 36px;
  display: flex;
  flex-direction: column;
  gap: 28px;
}

.policy-section h2 {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--fs-lg);
  font-weight: 700;
  margin-bottom: 10px;
}

.policy-section h2 .material-symbols-rounded {
  font-size: 22px;
  color: var(--accent-text);
}

.policy-section p {
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  line-height: 1.7;
  margin-bottom: 8px;
}

.policy-section p:last-child {
  margin-bottom: 0;
}

.policy-section ul {
  margin: 8px 0 0 20px;
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  line-height: 1.8;
}

.policy-section a {
  color: var(--accent-text);
  text-decoration: underline;
  text-underline-offset: 2px;
}

.policy-section a:hover {
  color: var(--accent-hover);
}

@media (max-width: 768px) {
  .policy-card {
    padding: 24px;
  }

  .hero-section h1 {
    font-size: var(--fs-2xl);
  }
}
</style>
