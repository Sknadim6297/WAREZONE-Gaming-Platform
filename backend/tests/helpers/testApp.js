const { MongoMemoryReplSet } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const { resetTxnSupportCache } = require('../../services/mongoTxn');

let replSet = null;

async function startTestDatabase() {
  resetTxnSupportCache();
  replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });
  const uri = replSet.getUri('skwin_test');
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
  resetTxnSupportCache();
  return uri;
}

async function stopTestDatabase() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  if (replSet) {
    await replSet.stop();
    replSet = null;
  }
  resetTxnSupportCache();
}

async function clearDatabase() {
  const collections = mongoose.connection.collections;
  for (const key of Object.keys(collections)) {
    await collections[key].deleteMany({});
  }
}

function loadApp() {
  // Require after env + mongoose are ready
  // eslint-disable-next-line global-require
  const { app } = require('../../server');
  return app;
}

module.exports = {
  startTestDatabase,
  stopTestDatabase,
  clearDatabase,
  loadApp,
};
