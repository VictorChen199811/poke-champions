import axios from 'axios'

function newsBaseURL() {
  const root = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')
  return root ? `${root}/api/news/official` : '/api/news/official'
}

export const officialNewsApi = axios.create({
  baseURL: newsBaseURL(),
  timeout: 30000,
  headers: import.meta.env.VITE_API_KEY
    ? { 'X-Api-Key': import.meta.env.VITE_API_KEY }
    : {},
})

export async function fetchOfficialNews(locale, size = 30) {
  const { data } = await officialNewsApi.get('', { params: { locale, size } })
  return data
}

/** 官方新聞原文連結：舊網域的文章頁改指向目前可開啟的新聞站 */
export function newsSourceHref(item) {
  const raw = String(item?.sourceUrl || '').trim()
  if (!raw) return ''
  return raw.replace(
    /^https:\/\/www\.pokemonchampions\.jp\/([a-z-]+)\/news\/page\/(.+)$/i,
    'https://champions-news.pokemon-home.com/$1/page/$2',
  )
}
