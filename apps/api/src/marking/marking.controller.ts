import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import { Answer, NoContent } from '../answer.ts';
import { idSchema } from '../assignments/assignments.schemas.ts';
import { Roles, User } from '../auth/auth.guard.ts';
import { ComparisonView, type CurrentUser, MarkingSheet, QueueItem, SavedDraft, SubmitResult } from '../contract.ts';
import {
  type CorrectionInput,
  correctionSchema,
  type LinesInput,
  linesSchema,
  type SettlementInput,
  settlementSchema,
} from './marking.schemas.ts';
import { MarkingService } from './marking.service.ts';

@Controller()
export class MarkingController {
  constructor(@Inject(MarkingService) private readonly marking: MarkingService) {}

  @Roles('marker')
  @Get('queue')
  @Answer(QueueItem, { list: true })
  queue(@User() user: CurrentUser): Promise<QueueItem[]> {
    return this.marking.queue(user.id);
  }

  @Roles('marker')
  @Get('submissions/:id/mark')
  @Answer(MarkingSheet)
  sheet(
    @User() user: CurrentUser,
    @Param('id', { schema: idSchema }) id: string,
  ): Promise<MarkingSheet> {
    return this.marking.sheet(user.id, id);
  }

  @Roles('marker')
  @Put('submissions/:id/mark')
  @Answer(SavedDraft)
  saveDraft(
    @User() user: CurrentUser,
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: linesSchema }) body: LinesInput,
  ): Promise<SavedDraft> {
    return this.marking.saveDraft(user.id, id, body);
  }

  @Roles('marker')
  @Post('submissions/:id/mark/submit')
  @HttpCode(200)
  @Answer(SubmitResult)
  submit(
    @User() user: CurrentUser,
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: linesSchema }) body: LinesInput,
  ): Promise<SubmitResult> {
    return this.marking.submit(user.id, id, body);
  }

  @Roles('coordinator', 'marker')
  @Get('submissions/:id/comparison')
  @Answer(ComparisonView)
  comparison(
    @User() user: CurrentUser,
    @Param('id', { schema: idSchema }) id: string,
  ): Promise<ComparisonView> {
    return this.marking.comparison(user, id);
  }

  @Roles('coordinator')
  @Post('submissions/:id/settlement')
  @HttpCode(204)
  @NoContent()
  settle(
    @User() user: CurrentUser,
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: settlementSchema }) body: SettlementInput,
  ): Promise<void> {
    return this.marking.settle(user.id, id, body);
  }

  @Roles('coordinator')
  @Post('submissions/:id/corrections')
  @HttpCode(204)
  @NoContent()
  correct(
    @User() user: CurrentUser,
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: correctionSchema }) body: CorrectionInput,
  ): Promise<void> {
    return this.marking.correct(user.id, id, body);
  }
}
