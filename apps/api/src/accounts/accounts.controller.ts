import { Body, Controller, Get, HttpCode, Inject, Ip, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { z } from 'zod';
import { Answer, NoContent } from '../answer.ts';
import { idSchema } from '../assignments/assignments.schemas.ts';
import { Public, Roles, User } from '../auth/auth.guard.ts';
import { SESSION_COOKIE } from '../auth/auth.service.ts';
import { Created, type CurrentUser, Person } from '../contract.ts';
import {
  type InvitationInput,
  invitationSchema,
  linkSchema,
  passwordChangeSchema,
  resetRequestSchema,
} from './accounts.schemas.ts';
import { AccountsService } from './accounts.service.ts';

@Controller()
export class AccountsController {
  constructor(@Inject(AccountsService) private readonly accounts: AccountsService) {}

  @Roles('coordinator')
  @Get('people')
  @Answer(Person, { list: true })
  people(): Promise<Person[]> {
    return this.accounts.people();
  }

  @Roles('coordinator')
  @Post('people')
  @Answer(Created, { status: 201 })
  invite(@Body({ schema: invitationSchema }) body: InvitationInput): Promise<Created> {
    return this.accounts.invite(body);
  }

  @Roles('coordinator')
  @Post('people/:id/invitation')
  @HttpCode(204)
  @NoContent()
  inviteAgain(@Param('id', { schema: idSchema }) id: string): Promise<void> {
    return this.accounts.inviteAgain(id);
  }

  /** The answer is the same for every address. */
  @Public()
  @Post('auth/password-reset-requests')
  @HttpCode(204)
  @NoContent()
  askForReset(
    @Body({ schema: resetRequestSchema }) body: z.infer<typeof resetRequestSchema>,
    @Ip() ip: string,
  ): Promise<void> {
    return this.accounts.askForReset(body.email, ip);
  }

  @Public()
  @Post('auth/password-resets')
  @HttpCode(204)
  @NoContent()
  useLink(@Body({ schema: linkSchema }) body: z.infer<typeof linkSchema>): Promise<void> {
    return this.accounts.useLink(body.token, body.password);
  }

  @Roles('coordinator', 'marker')
  @Post('auth/password')
  @HttpCode(204)
  @NoContent()
  changePassword(
    @User() user: CurrentUser,
    @Body({ schema: passwordChangeSchema }) body: z.infer<typeof passwordChangeSchema>,
    @Req() request: Request,
    @Ip() ip: string,
  ): Promise<void> {
    return this.accounts.changePassword(user, String(request.cookies[SESSION_COOKIE]), body, ip);
  }
}
