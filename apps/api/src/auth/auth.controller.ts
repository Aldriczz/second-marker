import { Body, Controller, Get, HttpCode, Inject, Ip, Post, Req, Res } from '@nestjs/common';
import type { CookieOptions, Request, Response } from 'express';
import { z } from 'zod';
import { Answer, NoContent } from '../answer.ts';
import { storable } from '../assignments/assignments.schemas.ts';
import { CurrentUser } from '../contract.ts';
import { Public, Roles, User } from './auth.guard.ts';
import { AuthService, SESSION_COOKIE, SESSION_HOURS } from './auth.service.ts';

const loginSchema = z.object({
  email: storable.toLowerCase().min(1).max(254),
  // Not the rule for a new password, which may become stricter than an old one.
  password: z.string().min(1).max(200),
});

const COOKIE: CookieOptions = {
  httpOnly: true,
  // Another site cannot send a signed-in POST with this. The guard checks where a request comes from as well.
  sameSite: 'lax',
  secure: process.env.COOKIE_SECURE !== 'false',
  path: '/',
};

@Controller('auth')
export class AuthController {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  @Answer(CurrentUser)
  async login(
    @Body({ schema: loginSchema }) body: z.infer<typeof loginSchema>,
    @Ip() ip: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<CurrentUser> {
    const { user, token } = await this.auth.login(body.email, body.password, ip);
    response.cookie(SESSION_COOKIE, token, { ...COOKIE, maxAge: SESSION_HOURS * 60 * 60 * 1000 });
    return user;
  }

  @Roles('coordinator', 'marker')
  @Post('logout')
  @HttpCode(204)
  @NoContent()
  async logout(@Req() request: Request, @Res({ passthrough: true }) response: Response): Promise<void> {
    await this.auth.logout(String(request.cookies[SESSION_COOKIE]));
    response.clearCookie(SESSION_COOKIE, COOKIE);
  }

  @Roles('coordinator', 'marker')
  @Get('me')
  @Answer(CurrentUser)
  me(@User() user: CurrentUser): CurrentUser {
    return user;
  }
}
