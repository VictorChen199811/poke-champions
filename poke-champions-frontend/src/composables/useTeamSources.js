import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useLocalTeams } from './useLocalTeams'

export const BUILDER_SOURCE = '__builder__'

// Local records stay on this device. Only account entries have a share code.
export function useTeamSources(accountTeams, selected, builderLabelKey) {
  const { sorted } = useLocalTeams()
  const { t } = useI18n()
  const options = computed(() => [
    { value: BUILDER_SOURCE, label: t(builderLabelKey) },
    ...sorted().map(team => ({
      value: 'local:' + team.id,
      label: t('localTeams.deviceLabel') + ' · ' + team.title,
      local: team,
    })),
    ...accountTeams.value.map(team => ({
      value: team.shareCode,
      label: t('localTeams.accountLabel') + ' · ' + (team.title || team.shareCode),
      account: team,
    })),
  ])
  const current = computed(() => options.value.find(option => option.value === selected.value))
  return { options, current }
}
