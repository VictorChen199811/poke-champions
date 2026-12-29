<script setup>
import PolicyDocument from '../components/ui/PolicyDocument.vue'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const siteName = 'Poké Champions'
const siteUrl = 'https://victorpoke-champions.com'
const contactEmail = 'lujiang.scout@gmail.com'
</script>

<template>
  <PolicyDocument icon="shield" :title="t('privacy.title')" date="2026-12-29" date-key="privacy.lastUpdated">
    <article>
      <h2><span translate="no" class="material-symbols-rounded" aria-hidden="true">info</span>{{ t('privacy.overview') }}</h2>
      <p>{{ t('privacy.overviewText', { siteName, siteUrl }) }}</p>
    </article>

    <article>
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
      <p>{{ t('privacy.dataCollectionReplays') }}</p>
      <p>{{ t('privacy.dataCollectionPlanner') }}</p>
      <p>{{ t('privacy.dataCollectionText2') }}</p>
    </article>

    <article>
      <h2><span translate="no" class="material-symbols-rounded" aria-hidden="true">public</span>{{ t('privacy.sharing') }}</h2>
      <ul>
        <li>{{ t('privacy.sharingItems.public') }}</li>
        <li>{{ t('privacy.sharingItems.unlisted') }}</li>
        <li>{{ t('privacy.sharingItems.owner') }}</li>
      </ul>
    </article>

    <article>
      <h2><span translate="no" class="material-symbols-rounded" aria-hidden="true">cookie</span>{{ t('privacy.cookies') }}</h2>
      <p>{{ t('privacy.cookiesText1') }}</p>
      <p>{{ t('privacy.cookiesText2') }}</p>
      <p>{{ t('privacy.builderAnalytics') }}</p>
    </article>

    <article>
      <h2><span translate="no" class="material-symbols-rounded" aria-hidden="true">ads_click</span>{{ t('privacy.ads') }}</h2>
      <p>{{ t('privacy.adsText1') }}</p>
      <ul>
        <li>{{ t('privacy.thirdPartyItems.ga') }}</li>
        <li>{{ t('privacy.thirdPartyItems.adsense') }}</li>
        <li>{{ t('privacy.thirdPartyItems.firebase') }}</li>
        <li>{{ t('privacy.thirdPartyItems.gcp') }}</li>
      </ul>
      <i18n-t scope="global" keypath="privacy.adsText2" tag="p">
        <template #link>
          <a href="https://adssettings.google.com" target="_blank" rel="noopener noreferrer">{{ t('privacy.adsSettingsLink') }}</a>
        </template>
      </i18n-t>
    </article>

    <article>
      <h2><span translate="no" class="material-symbols-rounded" aria-hidden="true">delete</span>{{ t('privacy.retention') }}</h2>
      <p>{{ t('privacy.retentionTeams') }}</p>
      <p>{{ t('privacy.retentionAccount') }}</p>
    </article>

    <article>
      <h2><span translate="no" class="material-symbols-rounded" aria-hidden="true">link</span>{{ t('privacy.externalLinks') }}</h2>
      <p>{{ t('privacy.externalLinksText') }}</p>
    </article>

    <article>
      <h2><span translate="no" class="material-symbols-rounded" aria-hidden="true">child_care</span>{{ t('privacy.children') }}</h2>
      <p>{{ t('privacy.childrenText') }}</p>
    </article>

    <article>
      <h2><span translate="no" class="material-symbols-rounded" aria-hidden="true">edit_note</span>{{ t('privacy.changes') }}</h2>
      <p>{{ t('privacy.changesText') }}</p>
    </article>

    <article>
      <h2><span translate="no" class="material-symbols-rounded" aria-hidden="true">mail</span>{{ t('privacy.contact') }}</h2>
      <p>{{ t('privacy.contactText') }} <a class="contact-link" :href="'mailto:' + contactEmail">{{ contactEmail }}</a></p>
    </article>
  </PolicyDocument>
</template>
