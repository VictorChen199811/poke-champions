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
