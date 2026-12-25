import { Controller, Get, Inject, Param } from '@nestjs/common';
import { Answer } from '../answer.ts';
import { idSchema } from '../assignments/assignments.schemas.ts';
import { Roles, User } from '../auth/auth.guard.ts';
import { AnalysisView, type CurrentUser } from '../contract.ts';
import { AnalysisService } from './analysis.service.ts';

@Controller('assignments/:id/analysis')
export class AnalysisController {
  constructor(@Inject(AnalysisService) private readonly analysis: AnalysisService) {}

  @Roles('coordinator')
  @Get()
  @Answer(AnalysisView)
  view(@User() user: CurrentUser, @Param('id', { schema: idSchema }) id: string): Promise<AnalysisView> {
    return this.analysis.view(user.id, id);
  }
}
