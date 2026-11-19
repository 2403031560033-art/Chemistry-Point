import type { Router } from 'express';
import type { AppDeps } from '../deps.js';
import { authenticate, gate } from '../middleware/auth.js';
import { csrfGuard } from '../middleware/csrf.js';
import type { RouteDef } from './route.js';

/** Mount every RouteDef with the middleware its access level demands. Unknown access kinds fail closed. */
export function registerRoutes(router: Router, routes: RouteDef[], deps: AppDeps): void {
  const authMw = authenticate(deps);
  for (const r of routes) {
    const chain = [];
    if (r.csrf) chain.push(csrfGuard(deps));
    if (r.access.kind === 'auth') {
      chain.push(authMw, gate(deps, r.access));
    } else if (r.access.kind !== 'public') {
      throw new Error(`Route ${r.method.toUpperCase()} ${r.path} has no valid access rule`);
    }
    router[r.method](r.path, ...chain, r.handler);
  }
}
