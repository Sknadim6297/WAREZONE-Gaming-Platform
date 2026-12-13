/**
 * Safe environment probe — prints classifications only, never secret values.
 * Usage: node scripts/probe-safe-env.js
 */
const fs = require('fs');
const path = require('path');

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const out = {};
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if (
      (v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))
    ) {
      v = v.slice(1, -1);
    }
    out[m[1]] = v;
  }
  return out;
}

function classifyUri(u) {
  if (!u) return { present: false };
  const s = String(u).trim();
  const lower = s.toLowerCase();
  const looksLocal =
    /localhost|127\.0\.0\.1|0\.0\.0\.0|mongodb:\/\/mongo(:|\/)/.test(lower) ||
    /\/(warezone|sk[_-]?win)?[_-]?(test|dev|local)\b/.test(lower);
  const looksAtlas = /mongodb\.net|\.mongodb\.net|atlas/.test(lower);
  const looksProdName = /\/(prod|production|live|main)\b/.test(lower);
  const dbMatch = lower.match(/\/([^/?]+)(\?|$)/);
  const dbName = dbMatch ? dbMatch[1] : '(unknown)';
  let host = '(parse-fail)';
  try {
    const withoutProto = s.replace(/^mongodb(\+srv)?:\/\//, '');
    host = withoutProto.split('/')[0].replace(/.*@/, '').split(',')[0].replace(/:\d+$/, '');
  } catch (_) {
    /* ignore */
  }
  const hostHint =
    /localhost|127\.0\.0\.1/.test(host) ? host : host.split('.').slice(-2).join('.') || '(redacted)';
  return {
    present: true,
    dbName,
    hostHint,
    looksLocal,
    looksAtlas,
    looksProdName,
    hostClass: looksLocal ? 'LOCALISH' : looksAtlas ? 'ATLAS/REMOTE' : 'OTHER',
  };
}

async function main() {
  const root = path.join(__dirname, '..', '..');
  const backend = path.join(__dirname, '..');
  const rootEnv = loadEnvFile(path.join(root, '.env'));
  const beEnv = loadEnvFile(path.join(backend, '.env'));
  const env = { ...rootEnv, ...beEnv, ...process.env };

  const uri = beEnv.MONGODB_URI || rootEnv.MONGODB_URI || process.env.MONGODB_URI;
  const report = {
    nodeVersion: process.version,
    nodeEnv: beEnv.NODE_ENV || rootEnv.NODE_ENV || process.env.NODE_ENV || '(unset)',
    paymentEnabled: beEnv.PAYMENT_ENABLED || rootEnv.PAYMENT_ENABLED || '(unset)',
    jwtSecretConfigured: !!(beEnv.JWT_SECRET || rootEnv.JWT_SECRET),
    jwtLooksDefaultPlaceholder: ['your-secret-key', 'secret', 'changeme'].includes(
      String(beEnv.JWT_SECRET || rootEnv.JWT_SECRET || '').trim()
    ),
    zapupiKeyConfigured: !!(beEnv.ZAPUPI_KEY || rootEnv.ZAPUPI_KEY),
    zapupiEnv: beEnv.ZAPUPI_ENV || rootEnv.ZAPUPI_ENV || '(unset)',
    publicBaseUrlSet: !!(beEnv.PUBLIC_BASE_URL || rootEnv.PUBLIC_BASE_URL),
    allowDummyTopupEnv: beEnv.ALLOW_DUMMY_TOPUP || rootEnv.ALLOW_DUMMY_TOPUP || '(unset)',
    mongo: classifyUri(uri),
    backendEnvKeyNames: Object.keys(beEnv).sort(),
    rootEnvKeyNames: Object.keys(rootEnv).sort(),
  };

  if (!uri) {
    report.connectivity = { ok: false, reason: 'NO_MONGODB_URI' };
    console.log(JSON.stringify(report, null, 2));
    process.exit(0);
  }

  let mongoose;
  try {
    mongoose = require('mongoose');
  } catch (e) {
    report.connectivity = { ok: false, reason: 'MONGOOSE_NOT_INSTALLED' };
    console.log(JSON.stringify(report, null, 2));
    process.exit(0);
  }

  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
    let hello = {};
    try {
      hello = await mongoose.connection.db.admin().command({ hello: 1 });
    } catch (_) {
      try {
        hello = await mongoose.connection.db.admin().command({ isMaster: 1 });
      } catch (__) {
        /* ignore */
      }
    }
    const colls = await mongoose.connection.db.listCollections().toArray();
    const isReplica = !!(
      hello.setName ||
      (hello.hosts && hello.hosts.length) ||
      hello.msg === 'isdbgrid'
    );

    let txnSupport = false;
    let txnError = null;
    try {
      const session = await mongoose.startSession();
      session.startTransaction();
      const c = mongoose.connection.collection('_txn_probe_skwin');
      await c.insertOne({ _t: Date.now() }, { session });
      await session.abortTransaction();
      session.endSession();
      await c.deleteMany({}).catch(() => {});
      txnSupport = true;
    } catch (e) {
      txnError = String(e.message || e).slice(0, 240);
    }

    report.connectivity = {
      ok: true,
      dbName: mongoose.connection.name,
      collectionCount: colls.length,
      sampleCollections: colls.slice(0, 10).map((c) => c.name),
      replicaSetOrMongos: isReplica,
      setName: hello.setName || null,
      transactionProbeOk: txnSupport,
      transactionProbeError: txnError,
    };
    await mongoose.disconnect();
  } catch (e) {
    report.connectivity = {
      ok: false,
      reason: String(e.message || e).slice(0, 240),
    };
  }

  console.log(JSON.stringify(report, null, 2));
}

main().catch((e) => {
  console.log(JSON.stringify({ ok: false, fatal: String(e.message || e).slice(0, 240) }));
  process.exit(1);
});
