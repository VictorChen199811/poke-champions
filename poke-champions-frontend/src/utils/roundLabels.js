import { STATUS_CONDITIONS } from './damageCalc'

export function roundLabels(t) {
  const statusList = [...STATUS_CONDITIONS.map(s=>s.id),'toxic']
  const statusName = s => s==='toxic' ? t('rounds.toxic') : t('damageCalc.'+(STATUS_CONDITIONS.find(x=>x.id===s)?.label || 'statusNone'))
  const reason = k => statusList.includes(k) ? statusName(k) : t('leads.'+k)
  const effect = k => statusList.includes(k) ? statusName(k) : t('rounds.'+k)
  return {statusList,statusName,reason,effect}
}
