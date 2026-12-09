import { lazy } from 'react';

// Shared entry point for the existing website and the standalone membership export.
const Membership = lazy(() => import('../pages/Membership'));
const MembershipPortal = lazy(() => import('../pages/MembershipPortal'));
const Admin = lazy(() => import('../pages/Admin'));

export const membershipRoutes = [
  { path: '/membership', Component: Membership },
  { path: '/membership-portal', Component: MembershipPortal },
  { path: '/admin', Component: Admin },
];
