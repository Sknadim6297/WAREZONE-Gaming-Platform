/**
 * PM2 process file for Hostinger VPS / Node hosting.
 * Usage: pm2 start ecosystem.config.cjs
 */
module.exports = {
  apps: [
    {
      name: 'warezone-api',
      script: 'app.js',
      instances: 1,
      exec_mode: 'fork',
      watch: false,
      max_memory_restart: '512M',
      env: {
        NODE_ENV: 'production',
      },
      // Hostinger / reverse proxies set PORT; do not hardcode here.
      time: true,
    },
  ],
};
