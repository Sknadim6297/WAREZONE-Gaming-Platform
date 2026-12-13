const path = require('path');

/**
 * Read-only fallback for repository images and historical disk-only uploads.
 * Set UPLOADS_DIR on the media service to use an existing upload directory.
 */
const uploadsDir =
  process.env.UPLOADS_DIR ||
  path.join(__dirname, '..', 'uploads');

module.exports = { uploadsDir };
