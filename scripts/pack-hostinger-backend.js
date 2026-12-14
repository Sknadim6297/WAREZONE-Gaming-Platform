/**
 * Build deploy/hostinger-backend.zip for Hostinger Node hosting (api.nazora.tech).
 * Excludes node_modules, secrets, tests, and local upload binaries.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const BACKEND = path.join(ROOT, 'backend');
const STAGING = path.join(ROOT, 'deploy', 'hostinger-backend');
const ZIP_OUT = path.join(ROOT, 'deploy', 'hostinger-backend.zip');

const SKIP_DIR_NAMES = new Set([
  'node_modules',
  'tests',
  '.git',
  '.expo',
  'coverage',
]);

const SKIP_FILE_NAMES = new Set([
  '.env',
  '.dev-memory-mongo-uri',
  'tmp-stage4.json',
  'npm-debug.log',
  'yarn-error.log',
]);

function rmrf(p) {
  fs.rmSync(p, { recursive: true, force: true });
}

function ensureDir(p) {
  fs.mkdirSync(p, { recursive: true });
}

function copyFile(src, dest) {
  ensureDir(path.dirname(dest));
  fs.copyFileSync(src, dest);
}

function shouldSkip(relPosix, isDir) {
  const parts = relPosix.split('/');
  if (parts.some((p) => SKIP_DIR_NAMES.has(p))) return true;
  const base = parts[parts.length - 1];
  if (!isDir && SKIP_FILE_NAMES.has(base)) return true;
  if (!isDir && base.endsWith('.log')) return true;
  // Skip local uploaded media binaries (keep folder via .gitkeep later)
  if (parts[0] === 'uploads' && !isDir && base !== '.gitkeep') return true;
  return false;
}

function walkCopy(srcDir, destDir, rel = '') {
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const relPosix = rel ? `${rel}/${entry.name}` : entry.name;
    if (shouldSkip(relPosix, entry.isDirectory())) continue;
    const from = path.join(srcDir, entry.name);
    const to = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      ensureDir(to);
      walkCopy(from, to, relPosix);
    } else {
      copyFile(from, to);
    }
  }
}

function writeProductionEnvExample(dest) {
  const body = `# WAREZONE API — Hostinger production (.env)
# Copy to .env on the server and fill secrets. NEVER commit .env.

NODE_ENV=production
PORT=5000
# Hostinger often injects PORT — keep TRUST_PROXY=1 behind their reverse proxy.
TRUST_PROXY=1
# Primary Hostinger API runs cron/jobs; keep true here. Set false on Render rollback only.
ENABLE_BACKGROUND_JOBS=true
# If the panel wraps server.js (require.main !== module), keep this on OR use startup file app.js
FORCE_START_SERVER=1
HOSTINGER=1

# Use the SAME MongoDB Atlas URI as production so data is preserved.
MONGODB_URI=mongodb+srv://USER:PASS@cluster0.xxxxx.mongodb.net/skwinn?retryWrites=true&w=majority

JWT_SECRET=CHANGE_ME_TO_A_LONG_RANDOM_SECRET

# Public HTTPS origin (no trailing slash) — DNS must point api.nazora.tech here
PUBLIC_BASE_URL=https://api.nazora.tech
BACKEND_URL=https://api.nazora.tech

# Leave unset so /uploads is served same-origin from MongoDB (survives redeploys).
# Only set if you run a separate media host on another HTTPS origin.
# MEDIA_PUBLIC_ORIGIN=https://media.nazora.tech

# Marketing site (optional redirects)
FRONTEND_URL=https://sk-win-web.onrender.com
WEBSITE_URL=https://sk-win-web.onrender.com
SERVE_WEBSITE=false

# --- Payments: keep DISABLED until ZapUPI approval + compliance ---
PAYMENT_ENABLED=false
ALLOW_DUMMY_TOPUP=false
ZAPUPI_ENABLED=false
ZAPUPI_ENV=test
ZAPUPI_KEY=
ZAPUPI_CASHIER_ID=6545
ZAPUPI_WEBHOOK_SECRET=
ZAPUPI_LIVE_CASHIER_VERIFIED=false
ZAPUPI_WEBHOOK_INGRESS_VERIFIED=false
ZAPUPI_MIN_AMOUNT=1
ZAPUPI_MAX_AMOUNT=10000
# Webhook (set in ZapUPI panel after DNS/HTTPS works):
#   https://api.nazora.tech/api/payments/zapupi/webhook

SUPPORT_EMAIL=support@warzoneff.com
SUPPORT_PHONE=+91 6297616918

GOOGLE_WEB_CLIENT_ID=
GOOGLE_ANDROID_CLIENT_ID=
# GOOGLE_IOS_CLIENT_ID=

# Optional email OTP
# SMTP_HOST=smtp.gmail.com
# SMTP_PORT=587
# SMTP_USER=
# SMTP_PASS=
# SMTP_FROM=WAREZONE <support@warzoneff.com>
`;
  fs.writeFileSync(dest, body, 'utf8');
}

function writeDeployInstructions(dest) {
  const body = `# Hostinger deployment — api.nazora.tech

This package is the WAREZONE Express API (Node 20+), ready for Hostinger **VPS** or **Node.js** hosting.
Production payments stay **disabled** until you explicitly set \`PAYMENT_ENABLED=true\` after ZapUPI/compliance checks.

## ZIP contents

- \`app.js\` — **Hostinger startup file** (calls \`listen()\` immediately; MongoDB connects async)
- \`server.js\` — Express app + \`startServer()\` (also works for Render via \`node server.js\`)
- \`ecosystem.config.cjs\` — PM2 config (\`app.js\`)
- \`package.json\` — \`npm start\` → \`node app.js\`
- \`.env.example\` — copy to \`.env\` and fill secrets (not included in ZIP)
- routes, models, services, admin-web, ZapUPI cashier \`6545\` support
- \`release.config.cjs\` + brand logo assets

**Not included:** \`node_modules\`, \`.env\`, secrets, local upload binaries, tests.

## 1) DNS (Hostinger hPanel)

1. Open **Domains → nazora.tech → DNS / DNS Zone Editor**.
2. Add record:
   - Type: **A** (or **CNAME** if Hostinger documents a hostname target)
   - Name/Host: \`api\`
   - Points to: your Hostinger VPS public IPv4
   - TTL: 300 (or default)
3. Wait until \`api.nazora.tech\` resolves:
   \`\`\`bash
   nslookup api.nazora.tech
   \`\`\`

## 2) Upload & install (VPS / SSH)

1. Upload \`hostinger-backend.zip\` to the server (File Manager or SCP).
2. Unzip into the app directory, e.g. \`/home/USER/warezone-api\` (or the Node app root Hostinger shows).
3. SSH in and run:
   \`\`\`bash
   cd /home/USER/warezone-api
   cp .env.example .env
   nano .env   # set MONGODB_URI (same Atlas DB), JWT_SECRET, ZAPUPI_KEY, PUBLIC_BASE_URL
   npm ci --omit=dev
   \`\`\`
4. Start with PM2 (recommended):
   \`\`\`bash
   npm install -g pm2
   pm2 start ecosystem.config.cjs
   pm2 save
   pm2 startup
   \`\`\`
   Or: \`npm start\` (foreground / Hostinger “Run npm script” = \`start\`).

## 3) HTTPS / reverse proxy

- In hPanel, enable **SSL** for \`api.nazora.tech\` (Let's Encrypt).
- Proxy HTTPS → Node \`PORT\` (Hostinger Node app usually does this automatically).
- Keep \`TRUST_PROXY=1\` and \`PUBLIC_BASE_URL=https://api.nazora.tech\`.

## 4) Environment checklist

| Variable | Value |
|---|---|
| \`NODE_ENV\` | \`production\` |
| \`PUBLIC_BASE_URL\` | \`https://api.nazora.tech\` |
| \`MONGODB_URI\` | **Same Atlas URI** as current production (preserves data) |
| \`PAYMENT_ENABLED\` | \`false\` until approval |
| \`ZAPUPI_ENABLED\` | \`false\` until approval |
| \`ZAPUPI_CASHIER_ID\` | \`6545\` |
| \`ZAPUPI_KEY\` | from ZapUPI panel (server only) |
| \`JWT_SECRET\` | strong unique secret |

## 5) Verify

\`\`\`bash
curl -s https://api.nazora.tech/api/health
curl -s "https://api.nazora.tech/api/download/check?current=1.0.6&versionCode=7"
\`\`\`

Expect JSON \`status: OK\` and a JSON update-check payload (not HTML/404).

Admin panel: \`https://api.nazora.tech/admin/\`

## 6) Point the app at the new API

After health checks pass, set:

- App \`.env\` / EAS: \`EXPO_PUBLIC_API_URL=https://api.nazora.tech/api\`
- ZapUPI webhook: \`https://api.nazora.tech/api/payments/zapupi/webhook\`

Keep \`PAYMENT_ENABLED=false\`, database payment capabilities disabled, and ZapUPI live verification flags false until live payment verification is done.

## 7) Hostinger Node app settings (hPanel)

If using **Websites → Node.js** (not only raw VPS):

- **Application root:** folder where \`package.json\` lives
- **Application startup file:** **\`app.js\`** (required). Do not point the panel at \`server.js\` alone unless using \`npm start\`.
- **Application npm script:** \`start\` → \`node app.js\`
- **Node version:** 20.x
- **Application URL:** \`api.nazora.tech\`
- Hostinger must see \`[boot] after app.listen()\` in logs within 3 seconds. MongoDB connects after listen.

## Support notes

- Do **not** upload \`.env\` inside the ZIP; create it on the server.
- Do **not** enable \`PAYMENT_ENABLED\` until create-order + webhook + wallet credit are verified on this host.
- Database: reuse Atlas; do not wipe collections.
`;
  fs.writeFileSync(dest, body, 'utf8');
}

function zipWithPowerShell(sourceDir, zipPath) {
  if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
  const ps = [
    `$ErrorActionPreference='Stop'`,
    `Compress-Archive -Path '${sourceDir.replace(/'/g, "''")}\\*' -DestinationPath '${zipPath.replace(/'/g, "''")}' -Force`,
  ].join('; ');
  execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], { stdio: 'inherit' });
}

function main() {
  rmrf(STAGING);
  ensureDir(STAGING);

  walkCopy(BACKEND, STAGING);

  // Self-contained extras
  copyFile(path.join(ROOT, 'release.config.cjs'), path.join(STAGING, 'release.config.cjs'));
  const logoSrc = path.join(ROOT, 'assets', 'logo', 'WAREZONE_LOGO.png');
  if (fs.existsSync(logoSrc)) {
    copyFile(logoSrc, path.join(STAGING, 'assets', 'logo', 'WAREZONE_LOGO.png'));
  }

  ensureDir(path.join(STAGING, 'uploads'));
  fs.writeFileSync(path.join(STAGING, 'uploads', '.gitkeep'), '', 'utf8');
  ensureDir(path.join(STAGING, 'public', 'downloads'));
  fs.writeFileSync(
    path.join(STAGING, 'public', 'downloads', 'README.md'),
    'Optional APK files for /downloads. Prefer externalDownloadUrl in release.config.cjs.\n',
    'utf8'
  );

  writeProductionEnvExample(path.join(STAGING, '.env.example'));
  writeDeployInstructions(path.join(STAGING, 'HOSTINGER_DEPLOY.md'));

  // Ensure Hostinger entry calls startServer (do not overwrite with a bare require).
  if (!fs.existsSync(path.join(STAGING, 'app.js'))) {
    copyFile(path.join(BACKEND, 'app.js'), path.join(STAGING, 'app.js'));
  }

  ensureDir(path.dirname(ZIP_OUT));
  zipWithPowerShell(STAGING, ZIP_OUT);

  const st = fs.statSync(ZIP_OUT);
  console.log(
    JSON.stringify(
      {
        ok: true,
        zip: ZIP_OUT,
        bytes: st.size,
        staging: STAGING,
        paymentsDefault: 'PAYMENT_ENABLED=false',
      },
      null,
      2
    )
  );
}

main();
