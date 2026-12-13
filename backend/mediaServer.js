if (require.main === module) {
  require('dotenv').config({ path: require('node:path').join(__dirname, '.env') });
}

const express = require('express');
const mongoose = require('mongoose');
const { createMediaRouter, mediaHeaders } = require('./middleware/serveUpload');

const app = express();
app.disable('x-powered-by');
app.use('/uploads', createMediaRouter());
app.get('/health', mediaHeaders, (req, res) => {
  res.status(mongoose.connection.readyState === 1 ? 200 : 503).end();
});
app.use(mediaHeaders, (req, res) => res.status(404).end());

async function start() {
  await mongoose.connect(process.env.MONGODB_URI, { autoCreate: false, autoIndex: false });
  app.listen(process.env.PORT || 5001, '0.0.0.0', () => console.log('Media service listening'));
}

if (require.main === module) {
  start().catch((error) => {
    console.error('Media service could not start:', error.name);
    process.exitCode = 1;
  });
}

module.exports = { app };
