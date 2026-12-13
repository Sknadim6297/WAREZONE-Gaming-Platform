/**
 * Starts an isolated MongoDB replica set in memory for local preview.
 * Prints only the URI to stdout (last line) and keeps the process alive.
 */
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const fs = require('fs');
const path = require('path');

async function main() {
  const replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });
  const uri = replSet.getUri('skwin_preview');
  const out = path.join(__dirname, '..', '.dev-memory-mongo-uri');
  fs.writeFileSync(out, uri, 'utf8');
  console.log('MEMORY_MONGO_READY');
  console.log(uri);
  // Keep alive
  process.on('SIGINT', async () => {
    await replSet.stop();
    process.exit(0);
  });
  await new Promise(() => {});
}

main().catch((e) => {
  console.error('MEMORY_MONGO_FAILED', String(e.message || e).slice(0, 200));
  process.exit(1);
});
