/**
 * Hostinger production entry (preferred startup file).
 *
 * Hostinger requires app.listen() within ~3 seconds and often loads this file
 * such that server.js sees require.main !== module. This file ALWAYS starts
 * the HTTP listener immediately — no require.main / Hostinger env guards.
 *
 * Render / local can use either:
 *   node app.js
 *   node server.js   (auto-starts when require.main === module)
 */
console.log('[boot] app.js entry — calling startServer() now');
const { app, startServer } = require('./server');
const server = startServer();
console.log('[boot] app.js entry — startServer() returned (listen scheduled/active)');

module.exports = { app, server, startServer };
