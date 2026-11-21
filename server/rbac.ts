import type { NextFunction, Request, Response } from 'express';
import type { UserRole } from '../src/shared/types.ts';
import { resolveSessionFromRequest } from './auth.ts';

export interface RequestActor {
  uid: string;
  userId?: string;
  name: string;
  email: string;
  role: UserRole;
  baseRole?: UserRole;
  orgId: string;
}

export interface AuthedRequest extends Request {
  actor?: RequestActor;
}

export const PERMISSIONS: Record<string, UserRole[]> = {
  'incident:create': ['super_admin', 'emergency_commander', 'logistics_manager', 'field_responder', 'citizen_reporter'],
  'incident:manage': ['super_admin', 'emergency_commander', 'logistics_manager', 'field_responder'],
  'incident:verify': ['super_admin', 'emergency_commander'],
  'incident:reject': ['super_admin', 'emergency_commander'],
  'incident:escalate': ['super_admin', 'emergency_commander'],
  'incident:close': ['super_admin', 'emergency_commander'],
  'incident:archive': ['super_admin', 'emergency_commander'],
  'risk:assess': ['super_admin', 'emergency_commander', 'logistics_manager', 'analyst'],
  'alert:manage': ['super_admin', 'emergency_commander', 'logistics_manager', 'analyst', 'field_responder'],
  'relief:create': ['super_admin', 'emergency_commander', 'logistics_manager', 'field_responder', 'citizen_reporter'],
  'relief:verify': ['super_admin', 'emergency_commander', 'logistics_manager'],
  'relief:prioritize': ['super_admin', 'emergency_commander', 'logistics_manager'],
  'relief:override': ['super_admin', 'emergency_commander'],
  'warehouse:manage': ['super_admin', 'emergency_commander', 'logistics_manager'],
  'inventory:catalog': ['super_admin', 'emergency_commander', 'logistics_manager'],
  'inventory:move': ['super_admin', 'emergency_commander', 'logistics_manager', 'warehouse_operator'],
  'inventory:adjust': ['super_admin', 'emergency_commander', 'logistics_manager'],
  'inventory:transfer': ['super_admin', 'emergency_commander', 'logistics_manager'],
  'reservation:manage': ['super_admin', 'emergency_commander', 'logistics_manager', 'warehouse_operator'],
  'supply:manage': ['super_admin', 'emergency_commander', 'logistics_manager', 'warehouse_operator'],
  'allocation:recommend': ['super_admin', 'emergency_commander', 'logistics_manager'],
  'allocation:approve': ['super_admin', 'emergency_commander'],
  'allocation:reallocate': ['super_admin', 'emergency_commander', 'logistics_manager'],
  'fleet:manage': ['super_admin', 'emergency_commander', 'logistics_manager'],
  'driver:manage': ['super_admin', 'emergency_commander', 'logistics_manager'],
  'driver:view_contact': ['super_admin', 'emergency_commander', 'logistics_manager', 'warehouse_operator', 'field_responder'],
  'route:hazard_report': ['super_admin', 'emergency_commander', 'logistics_manager', 'field_responder'],
  'dispatch:create': ['super_admin', 'emergency_commander', 'logistics_manager'],
  'dispatch:approve': ['super_admin', 'emergency_commander'],
  'dispatch:cancel': ['super_admin', 'emergency_commander', 'logistics_manager'],
  'dispatch:load': ['super_admin', 'emergency_commander', 'logistics_manager', 'warehouse_operator'],
  'dispatch:update': ['super_admin', 'emergency_commander', 'logistics_manager', 'warehouse_operator', 'field_responder'],
  'delivery:confirm': ['super_admin', 'emergency_commander', 'logistics_manager', 'field_responder', 'warehouse_operator'],
  'delivery:verify': ['super_admin', 'emergency_commander', 'logistics_manager'],
  'ai:run': ['super_admin', 'emergency_commander', 'logistics_manager', 'analyst', 'field_responder'],
  'ai:coordinate': ['super_admin', 'emergency_commander', 'logistics_manager', 'analyst'],
  'ai:plan_approve': ['super_admin', 'emergency_commander'],
  'ai:plan_execute': ['super_admin', 'emergency_commander'],
  'ai:conflict_resolve': ['super_admin', 'emergency_commander', 'logistics_manager'],
  'ai:memory_write': ['super_admin', 'emergency_commander', 'logistics_manager', 'analyst'],
  'ai:simulate': ['super_admin', 'emergency_commander', 'logistics_manager', 'analyst'],
  'ai:monitoring_manage': ['super_admin', 'emergency_commander', 'logistics_manager', 'analyst'],
  'admin:reset_demo': ['super_admin', 'emergency_commander'],
};

/**
 * Populates req.actor strictly from a cryptographically verified server session
 * (HttpOnly session cookie or Bearer session token). Client-supplied x-resqflow-*
 * identity/role headers are never trusted.
 */
export function attachActor(req: AuthedRequest, _res: Response, next: NextFunction) {
  const resolved = resolveSessionFromRequest(req);
  if (resolved) {
    req.actor = {
      uid: resolved.user.uid,
      userId: resolved.user.id,
      name: resolved.user.name,
      email: resolved.user.email,
      role: resolved.user.role,
      baseRole: resolved.user.baseRole,
      orgId: resolved.user.orgId,
    };
  } else {
    req.actor = undefined;
  }
  next();
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.actor) {
    return res.status(401).json({
      error: 'Authentication required. Please sign in to access RESQFLOW AI.',
      code: 'AUTH_REQUIRED',
    });
  }
  return next();
}

export function requirePermission(permission: keyof typeof PERMISSIONS) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const actor = req.actor;
    if (!actor) {
      return res.status(401).json({
        error: 'Authentication required. Please sign in to continue.',
        code: 'AUTH_REQUIRED',
      });
    }
    const allowed = PERMISSIONS[permission] || [];
    if (!allowed.includes(actor.role)) {
      return res.status(403).json({
        error: `Forbidden: Role '${actor.role}' is not authorized for '${permission}'.`,
        code: 'FORBIDDEN',
        requiredRoles: allowed,
      });
    }
    next();
  };
}

// Simple sliding-window in-memory rate limiter for API protection
const rateHits = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(maxPerMinute = 240) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = req.ip || 'local';
    const now = Date.now();
    const entry = rateHits.get(key);
    if (!entry || now > entry.resetAt) {
      rateHits.set(key, { count: 1, resetAt: now + 60_000 });
      return next();
    }
    entry.count += 1;
    if (entry.count > maxPerMinute) {
      return res.status(429).json({ error: 'Rate limit exceeded. Please retry shortly.' });
    }
    next();
  };
}
