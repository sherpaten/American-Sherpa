const memberRoutes = require('../routes/members');
const memberPortalRoutes = require('../routes/memberPortal');
const authRoutes = require('../routes/auth');

// Mount once, after JSON/CORS middleware and before the final 404 handler.
function mountMembershipRoutes(app) {
  app.use('/api/members', memberRoutes);
  app.use('/api/member-portal', memberPortalRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/admin-community', require('../routes/memberCommunity').adminRouter);
}

module.exports = { mountMembershipRoutes };
