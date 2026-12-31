// Isolated builder QA. This Vite plugin is never loaded by npm run build.
import { createServer } from 'vite'
import { pathToFileURL } from 'node:url'

export function baselinePlugin({ impact = false } = {}) {
  const flag = impact ? 'all' : 'off'
  const title = impact ? 'Local impact' : 'Local baseline'
  return {
    name: 'builder-baseline',
    apply: 'serve',
    config: () => ({
      define: {
        'import.meta.env.VITE_STARTER_TEAMS': JSON.stringify(flag),
        'import.meta.env.VITE_TEAM_GENERATION': JSON.stringify(flag),
      },
    }),
    transformIndexHtml: {
      order: 'pre',
      handler(html, context) {
        // The standalone performance fixture deliberately contains no Google tag.
        if (context?.path === '/scripts/team-generation-benchmark.html' && !/googletagmanager|gtag\s*\(/i.test(html)) return html
        const script = /<script async src="https:\/\/www\.googletagmanager\.com\/gtag\/js\?id=[^"]+"><\/script>/
        if (!script.test(html)) throw new Error('Cannot isolate the analytics tag. Check index.html.')
        return html.replace(script, `<script>
          (() => {
            const lines = []
            const panel = document.createElement('output')
            panel.setAttribute('aria-label', '${title}')
            panel.style.cssText = 'position:fixed;bottom:0;right:0;max-width:95vw;z-index:99999;white-space:pre-wrap;pointer-events:none;background:#111;color:white;font:12px monospace'
            panel.textContent = '${title} · GA4 off'
            document.addEventListener('DOMContentLoaded', () => document.body.appendChild(panel))
            if (new URLSearchParams(location.search).get('mobile_qa') === '1') {
              const timer = document.createElement('button')
              timer.type = 'button'
              timer.style.cssText = 'position:fixed;top:0;right:0;z-index:99999;min-height:44px;background:#111;color:white'
              timer.textContent = 'M1 ▶'
              let start = null, taps = 0
              document.addEventListener('click', e => {
                if (e.target === timer || start === null || !e.isTrusted) return
                taps++
                timer.textContent = '■ ' + taps
              }, true)
              timer.onclick = () => {
                if (start === null) {
                  start = performance.now()
                  taps = 0
                  timer.textContent = '■ 0'
                } else {
                  timer.textContent = taps + ' · ' + ((performance.now() - start) / 1000).toFixed(2) + 's ▶'
                  start = null
                }
              }
              document.addEventListener('DOMContentLoaded', () => document.body.appendChild(timer))
              panel.style.bottom = '80px'
            }
            window.gtag = (command, name, fields, done) => {
              if (command === 'get' && fields === 'session_id') return done(1)
              if (command !== 'event' || !/^(pwa_.*|damage_calculate|team_share|content_share|guide_tool_click|builder_enter|builder_issue|opening_view|team_complete|advice_view|tactic_run|battle_settled|starter_.*|team_gen_.*)$/.test(name)) return
              const keys = ['method', 'delivery', 'member_count', 'content_type', 'guide_slug', 'tool', 'initial_group', 'battle_format', 'source', 'status', 'action', 'result_count', 'duration_bucket', 'site_locale', 'install_entry', 'prompt_result', 'display_mode']
              lines.push([name, ...keys.map(key => fields[key]).filter(value => value != null)].join(' '))
              panel.textContent = ['${title} · GA4 off', ...lines.slice(-8)].join('\\n')
            }
          })()
        </script>`)
      },
    },
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const impact = process.argv.includes('--impact')
  const server = await createServer({
    plugins: [baselinePlugin({ impact })],
    server: { host: '127.0.0.1', port: impact ? 5211 : 5210, strictPort: true },
  })
  await server.listen()
  server.printUrls()
}
