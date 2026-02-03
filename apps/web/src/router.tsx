import { RootRoute, Route, Router } from '@tanstack/react-router';
import { RootLayout } from './views/RootLayout';
import { AdminDashboard } from './views/AdminDashboard';
import { InvitePage } from './views/InvitePage';

const rootRoute = new RootRoute({
  component: RootLayout
});

const indexRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/',
  component: AdminDashboard
});

const inviteRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/invite/$code',
  component: InvitePage
});

const routeTree = rootRoute.addChildren([indexRoute, inviteRoute]);

export const router = new Router({ routeTree });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
