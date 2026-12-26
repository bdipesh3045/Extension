// Express-compatible middleware. Pass getAuth() from your SERVER's Firebase Admin SDK.
module.exports = function requireFirebaseUser(adminAuth) {
  return async function (req, res, next) {
    const match = /^Bearer ([^\s]+)$/i.exec(req.headers.authorization || '');
    if (!match) return res.status(401).json({ error: 'Authentication required' });
    try {
      // true additionally checks revocation and disabled users.
      const user = await adminAuth.verifyIdToken(match[1], true);
      if (!user.uid) return res.status(401).json({ error: 'Invalid session' });
      req.auth = user;
    } catch (error) {
      const rejected = ['auth/argument-error', 'auth/invalid-id-token', 'auth/id-token-expired',
        'auth/id-token-revoked', 'auth/user-disabled', 'auth/user-not-found'].includes(error.code);
      return res.status(rejected ? 401 : 503).json({ error: rejected ? 'Invalid or expired session' : 'Authentication temporarily unavailable' });
    }
    return next();
  };
};
