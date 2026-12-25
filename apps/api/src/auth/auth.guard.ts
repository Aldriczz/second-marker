import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { CurrentUser, Role } from '../contract.ts';
import { AuthService, SESSION_COOKIE } from './auth.service.ts';

type RequestWithUser = Request & { user?: CurrentUser };

const ROLES = 'roles';
/** Every route names who may use it. Public is for routes without a session. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);
export const Public = () => SetMetadata(ROLES, 'public');

/** The signed-in user. The guard has already run when a handler asks for it. */
export const User = createParamDecorator(
  (_: unknown, context: ExecutionContext) => context.switchToHttp().getRequest<RequestWithUser>().user,
);

const READS = ['GET', 'HEAD', 'OPTIONS'];

/**
 * Another site can make the browser of a signed-in person send a request here. A browser says where a
 * request comes from, and a page cannot change that. A script outside a browser sends neither header, and
 * has no cookie of somebody else to misuse.
 */
function isFromAnotherSite(request: Request): boolean {
  const site = request.get('sec-fetch-site');
  if (site) return site !== 'same-origin' && site !== 'none';
  // Browsers leave the first header out on a page without https.
  const origin = request.get('origin');
  return origin !== undefined && (!URL.canParse(origin) || new URL(origin).host !== request.host);
}

/** Runs before every route. A route without @Roles or @Public is refused, so a forgotten line is safe. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RequestWithUser>();
    if (!READS.includes(request.method) && isFromAnotherSite(request)) {
      throw new ForbiddenException('This request comes from another site.');
    }
    const roles = this.reflector.get<Role[] | 'public' | undefined>(ROLES, context.getHandler());
    if (roles === 'public') return true;

    const token: unknown = request.cookies[SESSION_COOKIE];
    const user = typeof token === 'string' ? await this.auth.findUser(token) : null;
    if (!user) throw new UnauthorizedException('Sign in to continue.');
    if (!roles?.includes(user.role)) throw new ForbiddenException('Your role cannot do this.');
    request.user = user;
    return true;
  }
}
