import { Controller, Inject, type MessageEvent, Req, Sse } from '@nestjs/common';
import { ApiProduces, ApiResponse } from '@nestjs/swagger';
import type { Request } from 'express';
import type { Observable } from 'rxjs';
import { Roles, User } from '../auth/auth.guard.ts';
import { SESSION_COOKIE } from '../auth/auth.service.ts';
import { type CurrentUser, LiveEvent } from '../contract.ts';
import { LiveService } from './live.service.ts';

@Controller('events')
export class LiveController {
  constructor(@Inject(LiveService) private readonly live: LiveService) {}

  @Roles('coordinator', 'marker')
  @Sse()
  @ApiProduces('text/event-stream')
  @ApiResponse({ status: 200, standardSchema: LiveEvent, description: 'A stream that stays open' })
  events(@User() user: CurrentUser, @Req() request: Request): Observable<MessageEvent> {
    return this.live.stream(user.id, String(request.cookies[SESSION_COOKIE]));
  }
}
