<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

const { t, tm, rt } = useI18n()

const creator = computed(() => ({
  name: 'Victor',
  role: t('about.role'),
  bio: t('about.bio'),
  skills: ['Vue.js', 'Spring Boot', 'PostgreSQL', 'GCP'],
  links: [
    { label: 'GitHub', url: 'https://github.com/VictorChen199811/poke-champions', icon: 'code' },
    { label: 'Email', url: 'mailto:lujiang.scout@gmail.com', icon: 'mail' },
  ],
}))

const milestones = computed(() => [
  { icon: 'lightbulb', title: t('about.milestone.idea.title'), desc: t('about.milestone.idea.desc') },
  { icon: 'architecture', title: t('about.milestone.tech.title'), desc: t('about.milestone.tech.desc') },
  { icon: 'database', title: t('about.milestone.data.title'), desc: t('about.milestone.data.desc') },
  { icon: 'rocket_launch', title: t('about.milestone.launch.title'), desc: t('about.milestone.launch.desc') },
])

const siteSections = computed(() => {
  const rows = tm('about.siteSections')
  return Array.isArray(rows)
    ? rows.map((section) => ({
        title: rt(section.title),
        body: Array.isArray(section.body) ? section.body.map((p) => rt(p)) : [],
      }))
    : []
})
</script>

<template>
  <div class="about-page container">
    <section class="hero-section">
      <div class="hero-badge">
        <span translate="no" class="material-symbols-rounded" aria-hidden="true">person</span>
      </div>
      <h1>{{ t('about.title') }}</h1>
      <p class="hero-subtitle">{{ t('about.subtitle') }}</p>
    </section>

    <section class="creator-card">
      <div class="creator-avatar">
        <span translate="no" class="material-symbols-rounded" aria-hidden="true">face</span>
      </div>
      <div class="creator-info">
        <h2>{{ creator.name }}</h2>
        <span class="creator-role">{{ creator.role }}</span>
        <p class="creator-bio">{{ creator.bio }}</p>
        <div class="skill-tags">
          <span v-for="skill in creator.skills" :key="skill" class="skill-tag">{{ skill }}</span>
        </div>
        <div class="creator-links">
          <a
            v-for="link in creator.links"
            :key="link.label"
            :href="link.url"
            target="_blank"
            rel="noopener noreferrer"
            class="creator-link"
          >
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ link.icon }}</span>
            {{ link.label }}
          </a>
        </div>
      </div>
    </section>

    <section class="site-story-section">
      <h2 class="section-title">
        <span translate="no" class="material-symbols-rounded" aria-hidden="true">travel_explore</span>
        {{ t('about.siteIntroTitle') }}
      </h2>
      <article v-for="section in siteSections" :key="section.title" class="story-card">
        <h3>{{ section.title }}</h3>
        <p v-for="paragraph in section.body" :key="paragraph">{{ paragraph }}</p>
      </article>
    </section>

    <section class="milestones-section">
      <h2 class="section-title">
        <span translate="no" class="material-symbols-rounded" aria-hidden="true">timeline</span>
        {{ t('about.milestones') }}
      </h2>
      <div class="milestones-grid">
        <div v-for="(m, i) in milestones" :key="i" class="milestone-card">
          <div class="milestone-icon">
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ m.icon }}</span>
          </div>
          <h3>{{ m.title }}</h3>
          <p>{{ m.desc }}</p>
        </div>
      </div>
    </section>

    <section class="thanks-section">
      <div class="thanks-card">
        <span translate="no" class="material-symbols-rounded thanks-icon" aria-hidden="true">favorite</span>
        <h2>{{ t('about.thanks') }}</h2>
        <p>{{ t('about.thanksText') }}</p>
        <p class="disclaimer">{{ t('about.disclaimer') }}</p>
      </div>
    </section>
  </div>
</template>

<style scoped>
.about-page {
  max-width: 800px;
  display: flex;
  flex-direction: column;
  gap: 40px;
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
  font-size: var(--fs-md);
}

.creator-card {
  display: flex;
  gap: 28px;
  padding: 32px;
  background: var(--bg-glass);
  border: 1px solid var(--border);
  border-radius: var(--radius-xl);
  align-items: flex-start;
}

.creator-avatar {
  width: 80px;
  height: 80px;
  border-radius: 50%;
  background: linear-gradient(135deg, var(--accent), var(--accent-hover));
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.creator-avatar .material-symbols-rounded {
  font-size: 40px;
  color: white;
}

.creator-info {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.creator-info h2 {
  font-size: var(--fs-xl);
  font-weight: 700;
}

.creator-role {
  font-size: var(--fs-sm);
  color: var(--accent-text);
  font-weight: 600;
  background: var(--accent-soft);
  padding: 4px 12px;
  border-radius: var(--radius-sm);
  width: fit-content;
}

.creator-bio {
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  line-height: 1.6;
  margin-top: 4px;
}

.skill-tags {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 4px;
}

.skill-tag {
  font-size: var(--fs-xs);
  font-weight: 600;
  padding: 4px 12px;
  border-radius: var(--radius-sm);
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  color: var(--text-secondary);
}

.creator-links {
  display: flex;
  gap: 12px;
  margin-top: 8px;
}

.creator-link {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: var(--fs-sm);
  font-weight: 500;
  color: var(--text-secondary);
  padding: 8px 16px;
  border-radius: var(--radius-md);
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  transition: background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease, box-shadow 0.2s ease, transform 0.2s ease, opacity 0.2s ease;
}

.creator-link:hover {
  color: var(--accent-text);
  border-color: var(--accent);
  background: var(--accent-soft);
}

.creator-link .material-symbols-rounded {
  font-size: 18px;
}

.section-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--fs-lg);
  font-weight: 700;
  margin-bottom: 20px;
}

.section-title .material-symbols-rounded {
  font-size: 24px;
  color: var(--accent-text);
}

.site-story-section {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.story-card {
  padding: 24px;
  background: var(--bg-glass);
  border: 1px solid var(--border);
  border-radius: var(--radius);
}

.story-card h3 {
  font-size: var(--fs-md);
  font-weight: 700;
  margin-bottom: 10px;
}

.story-card p {
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  line-height: 1.75;
}

.story-card p + p {
  margin-top: 8px;
}

.milestones-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 16px;
}

.milestone-card {
  padding: 24px;
  background: var(--bg-glass);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  display: flex;
  flex-direction: column;
  gap: 10px;
  transition: border-color 0.2s;
}

.milestone-card:hover {
  border-color: var(--accent);
}

.milestone-icon {
  width: 40px;
  height: 40px;
  border-radius: var(--radius-md);
  background: var(--accent-soft);
  display: flex;
  align-items: center;
  justify-content: center;
}

.milestone-icon .material-symbols-rounded {
  font-size: 22px;
  color: var(--accent-text);
}

.milestone-card h3 {
  font-size: var(--fs-md);
  font-weight: 700;
}

.milestone-card p {
  font-size: var(--fs-sm);
  color: var(--text-secondary);
  line-height: 1.5;
}

.thanks-section {
  text-align: center;
}

.thanks-card {
  padding: 36px;
  background: var(--bg-glass);
  border: 1px solid var(--border);
  border-radius: var(--radius-xl);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}

.thanks-icon {
  font-size: 36px;
  color: var(--accent-text);
}

.thanks-card h2 {
  font-size: var(--fs-lg);
  font-weight: 700;
}

.thanks-card p {
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  line-height: 1.6;
  max-width: 540px;
}

.disclaimer {
  font-size: var(--fs-xs) !important;
  color: var(--text-muted) !important;
  margin-top: 8px;
}

@media (max-width: 768px) {
  .creator-card {
    flex-direction: column;
    align-items: center;
    text-align: center;
  }

  .creator-role {
    align-self: center;
  }

  .skill-tags {
    justify-content: center;
  }

  .creator-links {
    justify-content: center;
  }

  .milestones-grid {
    grid-template-columns: 1fr;
  }

  .hero-section h1 {
    font-size: var(--fs-2xl);
  }
}
</style>
