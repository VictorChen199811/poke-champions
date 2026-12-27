import { optimizeSpread } from '../utils/spreadOptimizer'

self.onmessage = ({ data }) => {
  try {
    self.postMessage(optimizeSpread(data))
  } catch {
    self.postMessage({ status: 'error' })
  }
}
