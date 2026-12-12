<script setup>
import CollapsibleCard from '../components/ui/CollapsibleCard.vue'
import HomeDashboard from '../components/HomeDashboard.vue'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useLocalePath } from '../composables/useLocalePath'

const { t, locale } = useI18n()
const { localePath } = useLocalePath()

const features = computed(() => [
  {
    icon: 'auto_awesome',
    title: t('home.feature.pokedex.title'),
    desc: t('home.feature.pokedex.desc'),
    link: localePath('/pokemon'),
    gradient: 'linear-gradient(135deg, rgba(230, 83, 79, 0.15), rgba(255, 150, 65, 0.1))',
    iconColor: '#ff9741',
  },
  {
    icon: 'shield',
    title: t('home.feature.types.title'),
    desc: t('home.feature.types.desc'),
    link: localePath('/types'),
    gradient: 'linear-gradient(135deg, rgba(171, 106, 200, 0.15), rgba(250, 113, 121, 0.1))',
    iconColor: '#ab6ac8',
  },
  {
    icon: 'speed',
    title: t('home.feature.speedTiers.title'),
    desc: t('home.feature.speedTiers.desc'),
    link: localePath('/speed-tiers'),
    gradient: 'linear-gradient(135deg, rgba(98, 188, 90, 0.15), rgba(74, 144, 217, 0.1))',
    iconColor: '#62bc5a',
  },
  {
    icon: 'compare_arrows',
    title: t('home.feature.speedCompare.title'),
    desc: t('home.feature.speedCompare.desc'),
    link: localePath('/speed-compare'),
    gradient: 'linear-gradient(135deg, rgba(74, 144, 217, 0.15), rgba(98, 188, 90, 0.1))',
    iconColor: '#4a90d9',
  },
  {
    icon: 'calculate',
    title: t('home.feature.damageCalc.title'),
    desc: t('home.feature.damageCalc.desc'),
    link: localePath('/damage-calc'),
    gradient: 'linear-gradient(135deg, rgba(230, 83, 79, 0.12), rgba(171, 106, 200, 0.12))',
    iconColor: '#e55353',
  },
  {
    icon: 'groups',
    title: t('home.feature.teamBuilder.title'),
    desc: t('home.feature.teamBuilder.desc'),
    link: localePath('/team-builder'),
    gradient: 'linear-gradient(135deg, rgba(76, 175, 80, 0.15), rgba(129, 199, 132, 0.1))',
    iconColor: '#4caf50',
  },
  {
    icon: 'insights',
    title: t('home.feature.vgcMeta.title'),
    desc: t('home.feature.vgcMeta.desc'),
    link: localePath('/meta'),
    gradient: 'linear-gradient(135deg, rgba(255, 179, 71, 0.15), rgba(230, 83, 79, 0.1))',
    iconColor: '#ffb347',
  },
  {
    icon: 'psychology_alt',
    title: t('nav.battleAdvisor'),
    desc: t('home.feature.battleAdvisor.desc'),
    link: localePath('/battle-advisor'),
    gradient: 'linear-gradient(135deg, rgba(74, 144, 217, 0.15), rgba(171, 106, 200, 0.1))',
    iconColor: '#8fa8de',
  },
  {
    icon: 'explore',
    title: t('nav.teams'),
    desc: t('home.feature.teams.desc'),
    link: localePath('/teams'),
    gradient: 'linear-gradient(135deg, rgba(98, 188, 90, 0.15), rgba(255, 179, 71, 0.1))',
    iconColor: '#62bc5a',
  },
  {
    icon: 'emoji_events',
    title: t('nav.tournaments'),
    desc: t('home.feature.tournaments.desc'),
    link: localePath('/tournaments'),
    gradient: 'linear-gradient(135deg, rgba(252, 208, 0, 0.14), rgba(255, 151, 65, 0.1))',
    iconColor: '#e6bc00',
  },
  {
    icon: 'feed',
    title: t('nav.news'),
    desc: t('home.feature.news.desc'),
    link: localePath('/news'),
    gradient: 'linear-gradient(135deg, rgba(230, 83, 79, 0.12), rgba(74, 144, 217, 0.12))',
    iconColor: '#e55353',
  },
  {
    icon: 'school',
    title: t('footer.guide'),
    desc: t('home.feature.guide.desc'),
    link: localePath('/guide'),
    gradient: 'linear-gradient(135deg, rgba(171, 106, 200, 0.15), rgba(74, 144, 217, 0.1))',
    iconColor: '#ab6ac8',
  },
])
</script>

<template>
  <div class="home">
    <section class="hero">
      <div class="hero-bg">
        <div class="hero-orb hero-orb-1"></div>
        <div class="hero-orb hero-orb-2"></div>
        <div class="hero-orb hero-orb-3"></div>
      </div>
      <div class="container hero-content">
        <div class="hero-badge">{{ t('home.badge') }}</div>
        <h1 class="hero-title">{{ locale === 'ja' ? t('home.feature.pokedex.title') : 'Poké Champions' }}</h1>
        <p class="hero-desc">{{ t('home.desc') }}<br/>{{ t('home.descLine2') }}</p>

        <router-link :to="localePath('/pokemon')" class="hero-cta">
          <span>{{ t('home.cta') }}</span>
          <span translate="no" class="material-symbols-rounded" aria-hidden="true">arrow_forward</span>
        </router-link>

        <p class="hero-disclaimer">{{ t('home.unofficialNote') }}</p>
      </div>
    </section>

    <HomeDashboard />

    <section class="features container">
      <h2 class="section-title">{{ t('home.featuresTitle') }}</h2>
      <div class="feature-grid">
        <router-link
          v-for="f in features"
          :key="f.link"
          :to="f.link"
          class="feature-card"
          :style="{ background: f.gradient }"
        >
          <div class="feature-icon-wrap">
            <span translate="no" class="material-symbols-rounded feature-icon" :style="{ color: f.iconColor }" aria-hidden="true">{{ f.icon }}</span>
          </div>
          <div class="feature-body">
            <h3>{{ f.title }}</h3>
            <p>{{ f.desc }}</p>
          </div>
          <span translate="no" class="material-symbols-rounded feature-arrow" aria-hidden="true">chevron_right</span>
        </router-link>
      </div>
    </section>

    <section class="site-intro container">
      <CollapsibleCard :title="t('home.introTitle')">
        <p>{{ t('home.introBody1') }}</p>
        <p>{{ t('home.introBody2') }}</p>
      </CollapsibleCard>
    </section>
  </div>
</template>

<style scoped>
.hero {
  position: relative;
  text-align: center;
  padding: 56px 0 40px;
  margin-top: -40px;
  overflow: hidden;
}

.hero-bg {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
}

.hero-orb {
  position: absolute;
  border-radius: 50%;
  filter: blur(80px);
  opacity: 0.5;
}

.hero-orb-1 {
  width: 400px;
  height: 400px;
  background: rgba(230, 83, 79, 0.2);
  top: -100px;
  left: 50%;
  transform: translateX(-50%);
  animation: float 8s ease-in-out infinite;
}

.hero-orb-2 {
  width: 300px;
  height: 300px;
  background: rgba(74, 144, 217, 0.15);
  bottom: -80px;
  left: -50px;
  animation: float 10s ease-in-out infinite reverse;
}

.hero-orb-3 {
  width: 250px;
  height: 250px;
  background: rgba(171, 106, 200, 0.12);
  top: 20%;
  right: -60px;
  animation: float 12s ease-in-out infinite;
}

@keyframes float {
  0%, 100% { transform: translateY(0) translateX(-50%); }
  50% { transform: translateY(-20px) translateX(-50%); }
}

.hero-content {
  position: relative;
  z-index: 1;
}

.hero-badge {
  display: inline-block;
  padding: 6px 18px;
  border-radius: var(--radius-pill);
  background: var(--accent-soft);
  color: var(--accent-text);
  font-size: var(--fs-sm);
  font-weight: 600;
  letter-spacing: 0.05em;
  margin-bottom: 20px;
  border: 1px solid rgba(230, 83, 79, 0.2);
}

.hero-title {
  font-size: 3.5rem;
  font-weight: 900;
  letter-spacing: -0.04em;
  line-height: 1.1;
  background: linear-gradient(135deg, #fff 0%, var(--accent) 100%);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;
  margin-bottom: 16px;
}

.hero-desc {
  color: var(--text-secondary);
  font-size: var(--fs-md);
  line-height: 1.7;
  max-width: 480px;
  margin: 0 auto 28px;
}

.stat-row {
  display: flex;
  justify-content: center;
  gap: 20px;
  margin-bottom: 36px;
  flex-wrap: wrap;
}

.stat-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 20px 32px;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  backdrop-filter: var(--glass-blur);
  min-width: 120px;
  transition: transform 0.2s ease, border-color 0.2s;
}

.stat-card:hover {
  transform: translateY(-2px);
  border-color: var(--border-light);
}

.stat-icon {
  font-size: 28px;
  font-variation-settings: 'FILL' 1;
}

.stat-num {
  font-size: var(--fs-2xl);
  font-weight: 800;
  color: var(--text-primary);
  line-height: 1;
}

.stat-label {
  font-size: var(--fs-xs);
  color: var(--text-muted);
  font-weight: 500;
}

.hero-cta {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 14px 32px;
  background: var(--accent-strong);
  color: var(--on-accent);
  font-weight: 700;
  font-size: var(--fs-md);
  border-radius: var(--radius-md);
  transition: background-color 0.25s ease, border-color 0.25s ease, color 0.25s ease, box-shadow 0.25s ease, transform 0.25s ease, opacity 0.25s ease;
  box-shadow: 0 4px 20px var(--accent-glow);
}

.hero-cta:hover {
  background: var(--accent-hover);
  transform: translateY(-2px);
  box-shadow: 0 8px 30px var(--accent-glow);
}

.hero-cta .material-symbols-rounded {
  font-size: 20px;
  transition: transform 0.2s;
}

.hero-cta:hover .material-symbols-rounded {
  transform: translateX(4px);
}

.section-title {
  font-size: var(--fs-xl);
  font-weight: 700;
  margin-bottom: 24px;
  color: var(--text-primary);
  letter-spacing: -0.02em;
}

.features {
  margin-top: 48px;
  padding-bottom: 24px;
}

.feature-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  gap: 12px;
}

.feature-card {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 18px 20px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  transition: background-color 0.25s ease, border-color 0.25s ease, color 0.25s ease, box-shadow 0.25s ease, transform 0.25s ease, opacity 0.25s ease;
  backdrop-filter: var(--glass-blur);
}

.feature-card:hover {
  border-color: var(--border-light);
  transform: translateX(4px);
  box-shadow: var(--shadow);
}

.feature-icon-wrap {
  width: 52px;
  height: 52px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-md);
  background: rgba(255, 255, 255, 0.06);
  flex-shrink: 0;
}

.feature-icon {
  font-size: 28px;
  font-variation-settings: 'FILL' 1;
}

.feature-body {
  flex: 1;
}

.feature-body h3 {
  font-size: var(--fs-md);
  font-weight: 700;
  margin-bottom: 4px;
  color: var(--text-primary);
}

.feature-body p {
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  line-height: 1.5;
}

.feature-arrow {
  color: var(--text-muted);
  font-size: 24px;
  transition: background-color 0.2s, border-color 0.2s, color 0.2s, box-shadow 0.2s, transform 0.2s, opacity 0.2s;
  flex-shrink: 0;
}

.feature-card:hover .feature-arrow {
  color: var(--text-primary);
  transform: translateX(4px);
}

.hero-disclaimer {
  margin-top: 24px;
  font-size: var(--fs-xs);
  color: var(--text-muted);
  line-height: 1.7;
  max-width: 640px;
  margin-left: auto;
  margin-right: auto;
}

.site-intro {
  padding-bottom: 48px;
}

.site-intro p {
  color: var(--text-secondary);
  font-size: var(--fs-md);
  line-height: 1.85;
}

.site-intro p + p {
  margin-top: 12px;
}

@media (max-width: 768px) {
  .hero {
    padding: 40px 0 28px;
    margin-top: -24px;
  }

  .hero-title {
    font-size: var(--fs-3xl);
  }

  .hero-desc {
    font-size: var(--fs-md);
  }

  .stat-row {
    gap: 12px;
  }

  .stat-card {
    padding: 16px 24px;
    min-width: 100px;
  }

  .stat-num {
    font-size: var(--fs-xl);
  }

  .feature-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .feature-card {
    padding: 16px;
    gap: 14px;
  }
}
</style>
