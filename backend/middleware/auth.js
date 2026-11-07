const jwt = require('jsonwebtoken');
const User = require('../models/User');

function getJwtSecret() {
  return process.env.JWT_SECRET || 'your-secret-key';
}

const authMiddleware = async (req, res, next) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];

    if (!token) {
      return res.status(401).json({ error: 'No token provided' });
    }

    const JWT_SECRET = getJwtSecret();
    if (
      process.env.NODE_ENV === 'production' &&
      (!process.env.JWT_SECRET ||
        process.env.JWT_SECRET === 'your-secret-key' ||
        process.env.JWT_SECRET === 'your_super_secret_jwt_key_change_this')
    ) {
      console.error('[auth] Refusing tokens: JWT_SECRET is missing or insecure in production');
      return res.status(500).json({ error: 'Server auth misconfigured' });
    }

    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await User.findById(decoded.userId).select('_id role status authVersion');
    if (!user) {
      return res.status(401).json({ error: 'Session expired. Please sign in again.' });
    }
    if (user.status === 'banned' || user.status === 'suspended') {
      return res.status(403).json({ error: 'Account is not active' });
    }

    // Best-effort JWT invalidation for admin sessions after password reset.
    // Older tokens won't have `v`, so we keep them valid until the next admin login.
    if (user.role === 'admin' && decoded.v !== undefined && decoded.v !== user.authVersion) {
      return res.status(401).json({ error: 'Session expired. Please sign in again.' });
    }

    req.userId = user._id;
    req.role = user.role;
    req.user = user;
    next();
  } catch (error) {
    res.status(401).json({ error: 'Invalid token' });
  }
};

/** Express middleware — requires authenticated admin role. */
const requireAdmin = async (req, res, next) => {
  try {
    if (!req.userId) {
      return res.status(401).json({ error: 'No token provided' });
    }
    if (req.role === 'admin') {
      return next();
    }
    const user = req.user || (await User.findById(req.userId).select('role'));
    if (!user || user.role !== 'admin') {
      return res.status(403).json({ error: 'Admin access required' });
    }
    req.role = 'admin';
    return next();
  } catch (error) {
    return res.status(403).json({ error: 'Admin access required' });
  }
};

module.exports = { authMiddleware, verifyToken: authMiddleware, requireAdmin };
