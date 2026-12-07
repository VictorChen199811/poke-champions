#!/usr/bin/env bash
# 一次性設定：讓 GitHub Actions 透過 Workload Identity Federation 部署到 GCP（不產生金鑰）。
# 可重複執行。需要已登入 gcloud（專案 Owner）與 gh。
#
#   ./scripts/setup-github-deploy.sh
set -euo pipefail

PROJECT_ID=poke-champions
REGION=asia-east1
REPO=VictorChen199811/poke-champions
AR_REPO=poke-repo
POOL=github
PROVIDER=github-oidc
SA_NAME=github-deployer
SA="${SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"

PROJECT_NUMBER=$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')
RUNTIME_SA="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"  # Cloud Run 服務的執行身分

# cloudbilling：firebase deploy 部署 Functions 前會查專案的帳單狀態
gcloud services enable iamcredentials.googleapis.com sts.googleapis.com cloudbilling.googleapis.com --project "$PROJECT_ID"

# 1. 部署用服務帳號
gcloud iam service-accounts describe "$SA" --project "$PROJECT_ID" >/dev/null 2>&1 ||
  gcloud iam service-accounts create "$SA_NAME" --project "$PROJECT_ID" --display-name "GitHub Actions deployer"

# 剛建立的服務帳號要幾十秒才會在 IAM 生效：失敗時重試
retry() { for i in 1 2 3 4 5 6 7 8; do "$@" && return 0; echo "重試中（$i）…" >&2; sleep 10; done; return 1; }

# 2. 權限：Cloud Run 部署、推映像、Firebase Hosting；PLAKORO 好友對戰的 Cloud Functions 與 Realtime Database 規則
#    （firebaseextensions.viewer：firebase deploy 部署 Functions 前會先列出專案裝了哪些 Extensions）
for role in roles/run.developer roles/firebasehosting.admin roles/serviceusage.serviceUsageConsumer \
  roles/cloudfunctions.developer roles/firebasedatabase.admin roles/firebaseextensions.viewer; do
  retry gcloud projects add-iam-policy-binding "$PROJECT_ID" --member "serviceAccount:$SA" --role "$role" --condition None --quiet >/dev/null
done
gcloud artifacts repositories add-iam-policy-binding "$AR_REPO" --project "$PROJECT_ID" --location "$REGION" \
  --member "serviceAccount:$SA" --role roles/artifactregistry.writer --quiet >/dev/null
# 部署時要以 Cloud Run 執行身分運行新版本
gcloud iam service-accounts add-iam-policy-binding "$RUNTIME_SA" --project "$PROJECT_ID" \
  --member "serviceAccount:$SA" --role roles/iam.serviceAccountUser --quiet >/dev/null
# firebase deploy 部署 Functions 前會檢查能不能以 App Engine 預設服務帳號運行（即使函式實際用的是上面那個）
gcloud iam service-accounts add-iam-policy-binding "${PROJECT_ID}@appspot.gserviceaccount.com" --project "$PROJECT_ID" \
  --member "serviceAccount:$SA" --role roles/iam.serviceAccountUser --quiet >/dev/null

# 3. Workload Identity Pool / Provider：只接受本 repo 的 main 分支
gcloud iam workload-identity-pools describe "$POOL" --project "$PROJECT_ID" --location global >/dev/null 2>&1 ||
  gcloud iam workload-identity-pools create "$POOL" --project "$PROJECT_ID" --location global --display-name "GitHub Actions"
gcloud iam workload-identity-pools providers describe "$PROVIDER" --project "$PROJECT_ID" --location global \
  --workload-identity-pool "$POOL" >/dev/null 2>&1 ||
  gcloud iam workload-identity-pools providers create-oidc "$PROVIDER" --project "$PROJECT_ID" --location global \
    --workload-identity-pool "$POOL" --display-name "GitHub OIDC" \
    --issuer-uri "https://token.actions.githubusercontent.com" \
    --attribute-mapping "google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref" \
    --attribute-condition "assertion.repository=='${REPO}' && assertion.ref=='refs/heads/main'"

POOL_ID="projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL}"
gcloud iam service-accounts add-iam-policy-binding "$SA" --project "$PROJECT_ID" \
  --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/${POOL_ID}/attribute.repository/${REPO}" --quiet >/dev/null

# 4. GitHub 設定（值不會印出）
gh variable set GCP_WIF_PROVIDER --repo "$REPO" --body "${POOL_ID}/providers/${PROVIDER}"
gh variable set GCP_DEPLOY_SA --repo "$REPO" --body "$SA"

ENV_FILE="$(dirname "$0")/../poke-champions-frontend/.env.production"
if [[ -f "$ENV_FILE" ]]; then
  val() { grep -E "^$1=" "$ENV_FILE" | head -1 | cut -d= -f2- || true; }
  for v in VITE_API_BASE_URL VITE_VGC_META_FORMAT VITE_META_SOURCE; do
    x=$(val "$v"); [[ -n "$x" ]] && gh variable set "$v" --repo "$REPO" --body "$x"
  done
  x=$(val VITE_API_KEY); [[ -n "$x" ]] && printf '%s' "$x" | gh secret set VITE_API_KEY --repo "$REPO"
else
  echo "找不到 $ENV_FILE：請手動設定 VITE_* variables 與 VITE_API_KEY secret" >&2
fi

# 5. Functions 建置映像檔的自動清理規則（超過 1 天自動刪除）。
#    部署帳號沒有權限設定它；沒設的話 firebase deploy 部署完函式後會以錯誤結束。
npx --yes firebase-tools@14 functions:artifacts:setpolicy --location asia-southeast1 \
  --project "$PROJECT_ID" --non-interactive --force

echo "完成。GCP_WIF_PROVIDER=${POOL_ID}/providers/${PROVIDER}  GCP_DEPLOY_SA=${SA}"
