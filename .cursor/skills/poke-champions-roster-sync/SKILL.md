---
name: poke-champions-roster-sync
description: 更新 Poké Champions 賽制名冊，包含尋找新 eligible URL、更新 Mega 映射表、執行完整同步流程。當使用者提及新賽制、賽制更新、新增寶可夢、名冊同步、M-X 賽制、roster sync 時使用。
---

# Poké Champions 賽制名冊同步

每次官方發布新賽制（如 M-B → M-C）時執行以下流程。

## Step 1：找到新賽制的 eligible URL

新聞頁 ID（`pageId`）與 eligible URL 的事件 ID 是**兩個不同的值**，必須各自查詢。

```bash
# 從新聞頁抓 eligible URL（替換 <PAGE_ID> 為新賽制的新聞頁 ID）
curl -s "https://news.pokemon-home.com/en/page/<PAGE_ID>.html" \
  | grep -o 'pokemonchampions\.jp[^"]*pokemon\.html'
```

輸出範例：`pokemonchampions.jp/battle/pages/events/rs178066986988lmoqpm/en/pokemon.html`

驗證 URL 確實有資料：

```bash
curl -s "https://web-view.app.pokemonchampions.jp/battle/pages/events/<EVENT_ID>/en/pokemon.html" \
  | grep -o 'const pokemons.*' | head -1 | cut -c1-100
```

## Step 2：更新 application.properties

`poke-champions-backend/src/main/resources/application.properties` 中確保有以下兩行（新賽制時更新值）：

```properties
scraper.page-id=<PAGE_ID>
scraper.eligible-url=https://web-view.app.pokemonchampions.jp/battle/pages/events/<EVENT_ID>/{lang}/pokemon.html
```

## Step 3：新增 Mega 名稱映射

**為什麼**：`PokemonNameMapper.java` 是靜態 Map，每次新賽制新增 Mega 都必須手動補入，否則爬蟲會 log `⚠ 無法映射` 並略過。

### 3a 取得中文名

```bash
curl -s "https://news.pokemon-home.com/tc/page/<PAGE_ID>.html" | python3 -c "
import sys
from html.parser import HTMLParser
class H4Parser(HTMLParser):
    def __init__(self):
        super().__init__(); self.in_h4=False; self.names=[]
    def handle_starttag(self, tag, attrs):
        if tag=='h4': self.in_h4=True
    def handle_endtag(self, tag):
        if tag=='h4': self.in_h4=False
    def handle_data(self, data):
        if self.in_h4:
            t=data.replace('\u200b','').replace('\u00a0',' ').strip()
            if t: self.names.append(t)
p=H4Parser(); p.feed(sys.stdin.read())
[print(repr(n)) for n in p.names]
"
```

### 3b 對應 PokeAPI slug

Mega slug 規則：`{base}-mega`，X/Y 形態為 `{base}-mega-x` / `{base}-mega-y`。

在 `PokemonNameMapper.java` 的兩個 static block 各補一組：

```java
// ZH_TO_API 區塊（新賽制 Mega）
zh.put("超級XXX", "xxx-mega");

// EN_TO_API 區塊（新賽制 Mega）
en.put("Mega XXX", "xxx-mega");
```

檔案路徑：`poke-champions-backend/src/main/java/com/pokechampions/backend/util/PokemonNameMapper.java`

## Step 4：修正 PokeAPI slug 異常寶可夢

部分寶可夢在 PokeAPI 的 slug 與顯示名稱不一致（性別形態、地區形態等）。
用圖鑑號碼確認：

```bash
curl -s "https://pokeapi.co/api/v2/pokemon/<DEX_NUMBER>" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d['name'])"
```

若 slug 不同，在 `RosterSyncController.java` 的 `POKEMON_DATA_FIXES` 加入修正：

```java
new PokemonDataFix("XXXX-000", DEX, "pokeapi-slug", "DisplayName", "中文名", "日文名", false)
```

已知案例：
- `pyroar` → PokeAPI slug 為 `pyroar-male`（#668）

## Step 5：重啟後端並執行同步

```bash
# 重啟
lsof -ti:8080 | xargs kill -9 2>/dev/null && sleep 3

cd poke-champions-backend && nohup mvn spring-boot:run > /tmp/springboot.log 2>&1 &

# 等待就緒
until curl -s http://localhost:8080/api/roster/health | grep -q "ok"; do sleep 3; done
echo "後端就緒"
```

依序執行同步 API（等上一步完成再執行下一步）：

| 順序 | API | 說明 | 預估時間 |
|---|---|---|---|
| 1 | `POST /api/roster/full-sync?pageId=<PAGE_ID>` | 爬名冊 + 種族值 | < 30 秒 |
| 2 | `POST /api/roster/apply-data-fixes` | 套用 slug 修正 | 即時 |
| 3 | `POST /api/roster/sync-stats` | 補齊種族值 | < 30 秒 |
| 4 | `POST /api/roster/sync-abilities` | 同步特性 | < 30 秒 |
| 5 | `POST /api/roster/sync-ability-details` | 特性中文名描述 | < 30 秒 |
| 6 | `POST /api/roster/sync-pokemon-japanese-names` | 日文名 | < 30 秒 |
| 7 | `POST /api/roster/sync-pokemon-moves?forceRefresh=true` | 招式可學習名單 | **~12 分鐘** |

> **注意**：步驟 7 必須加 `forceRefresh=true`，因為現有招式已標記為「已處理」，否則新寶可夢的招式關聯不會被更新（結果會是 skipped: 490, linked: 0）。

## Step 6：確認

```bash
# 確認 Mega 數量與種族值同步狀態
curl -s http://localhost:8080/api/roster/pokemon/mega | python3 -c "
import sys,json; data=json.load(sys.stdin)
print('Mega 總數:', len(data))
unsynced=[p for p in data if not p.get('statsSynced')]
if unsynced: [print('⚠ 未同步:', p['apiName']) for p in unsynced]
else: print('✅ 全部種族值已同步')
"
```

## 常見問題

| 問題 | 原因 | 解法 |
|---|---|---|
| `full-sync` 後寶可夢數量沒增加 | `scraper.eligible-url` 還是舊事件 ID | 執行 Step 1-2 更新 URL |
| Mega 形態沒有入庫 | `PokemonNameMapper` 缺少新 Mega 映射 | 執行 Step 3 |
| 特定寶可夢種族值 404 | PokeAPI slug 與顯示名稱不同 | 執行 Step 4 確認正確 slug |
| `sync-pokemon-moves` linked: 0 | 沒加 `forceRefresh=true` | 重跑加上參數 |
