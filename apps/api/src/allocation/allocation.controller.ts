import { Body, Controller, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import type { z } from 'zod';
import { Answer, NoContent } from '../answer.ts';
import { idSchema } from '../assignments/assignments.schemas.ts';
import { Roles, User } from '../auth/auth.guard.ts';
import { AllocationPreview, AllocationView, type CurrentUser } from '../contract.ts';
import { AllocationService, confirmSchema, previewSchema } from './allocation.service.ts';

@Controller('assignments/:id/allocation')
export class AllocationController {
  constructor(@Inject(AllocationService) private readonly allocation: AllocationService) {}

  @Roles('coordinator')
  @Get()
  @Answer(AllocationView)
  view(@User() user: CurrentUser, @Param('id', { schema: idSchema }) id: string): Promise<AllocationView> {
    return this.allocation.view(user.id, id);
  }

  @Roles('coordinator')
  @Post('preview')
  @HttpCode(200)
  @Answer(AllocationPreview)
  preview(
    @User() user: CurrentUser,
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: previewSchema }) body: z.infer<typeof previewSchema>,
  ): Promise<AllocationPreview> {
    return this.allocation.preview(user.id, id, body.markerIds);
  }

  @Roles('coordinator')
  @Post()
  @HttpCode(204)
  @NoContent()
  confirm(
    @User() user: CurrentUser,
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: confirmSchema }) body: z.infer<typeof confirmSchema>,
  ): Promise<void> {
    return this.allocation.confirm(user.id, id, body);
  }
}
