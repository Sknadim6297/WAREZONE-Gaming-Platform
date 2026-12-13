const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { getJwtSecret } = require('../config/jwt');

const authMiddleware = async (req, res, next) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];

    if (!token) {
      return res.status(401).json({ error: 'No token provided' });
    }

    const decoded = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
    const user = await User.findById(decoded.userId).select('_id role status authVersion');
    if (!user) {
      return res.status(401).json({ error: 'Session expired. Please sign in again.' });
    }
    if (user.status === 'banned' || user.status === 'suspended') {
      return res.status(403).json({ error: 'Account is not active' });
    }

    // Invalidate sessions after password reset for all roles (JWT carries authVersion as `v`).
    // Tokens minted before authVersion existed have no `v` — reject them once authVersion > 0.
    const currentVersion = Number(user.authVersion) || 0;
    if (decoded.v === undefined) {
      if (currentVersion > 0) {
        return res.status(401).json({ error: 'Session expired. Please sign in again.' });
      }
    } else if (Number(decoded.v) !== currentVersion) {
      return res.status(401).json({ error: 'Session expired. Please sign in again.' });
    }

    req.userId = user._id;
    req.role = user.role;
    req.user = user;
    next();
  } catch (error) {
    if (error && error.code === 'JWT_SECRET_REQUIRED') {
      return res.status(500).json({ error: 'Server auth configuration error' });
    }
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
