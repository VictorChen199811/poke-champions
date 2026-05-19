import axios from 'axios'

function trendBaseURL() {
  const root = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')
  return root ? `${root}/api/meta/trends` : '/api/meta/trends'
}

export const metaTrendApi = axios.create({
  baseURL: trendBaseURL(),
  timeout: 30000,
  headers: import.meta.env.VITE_API_KEY
    ? { 'X-Api-Key': import.meta.env.VITE_API_KEY }
    : {},
})

export async function fetchMetaTrends(format) {
  const { data } = await metaTrendApi.get('', { params: { format, autoCompute: true } })
  return data
}
