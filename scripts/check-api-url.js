const fs = require('fs');
const path = require('path');
const envPath = path.join(__dirname, '..', '.env');
if (!fs.existsSync(envPath)) {
  console.log(JSON.stringify({ apiUrl: 'MISSING' }));
  process.exit(0);
}
const text = fs.readFileSync(envPath, 'utf8');
const m = text.match(/^EXPO_PUBLIC_API_URL=(.*)$/m);
if (!m) {
  console.log(JSON.stringify({ apiUrl: 'MISSING' }));
  process.exit(0);
}
const raw = m[1].trim().replace(/^['"]|['"]$/g, '');
try {
  const u = new URL(raw);
  console.log(
    JSON.stringify({
      protocol: u.protocol,
      host: u.host,
      isLocal: /localhost|127\.|192\.168\.|10\./.test(u.hostname),
      pathEndsApi: /\/api\/?$/.test(u.pathname),
    })
  );
} catch {
  console.log(JSON.stringify({ apiUrl: 'BAD_URL' }));
}
