import { Body, Controller, Get, Header, HttpCode, Inject, Param, Post, Query } from '@nestjs/common';
import { Answer, CsvFile, NoContent } from '../answer.ts';
import { Roles, User } from '../auth/auth.guard.ts';
import { AssignmentDetail, AssignmentSummary, Created, type CurrentUser, Marker } from '../contract.ts';
import {
  type AllocationInput,
  allocationSchema,
  type AssignmentInput,
  assignmentSchema,
  idSchema,
  type PageInput,
  pageSchema,
  type SubmissionInput,
  submissionSchema,
} from './assignments.schemas.ts';
import { AssignmentsService } from './assignments.service.ts';

@Controller()
export class AssignmentsController {
  constructor(@Inject(AssignmentsService) private readonly assignments: AssignmentsService) {}

  @Roles('coordinator')
  @Get('markers')
  @Answer(Marker, { list: true })
  markers(): Promise<Marker[]> {
    return this.assignments.markers();
  }

  @Roles('coordinator')
  @Get('assignments')
  @Answer(AssignmentSummary, { list: true })
  list(@User() user: CurrentUser): Promise<AssignmentSummary[]> {
    return this.assignments.list(user.id);
  }

  @Roles('coordinator')
  @Post('assignments')
  @Answer(Created, { status: 201 })
  create(@User() user: CurrentUser, @Body({ schema: assignmentSchema }) body: AssignmentInput): Promise<Created> {
    return this.assignments.create(user.id, body);
  }

  @Roles('coordinator')
  @Get('assignments/:id')
  @Answer(AssignmentDetail)
  detail(
    @User() user: CurrentUser,
    @Param('id', { schema: idSchema }) id: string,
    @Query({ schema: pageSchema }) query: PageInput,
  ): Promise<AssignmentDetail> {
    return this.assignments.detail(user.id, id, query);
  }

  @Roles('coordinator')
  @Post('assignments/:id/submissions')
  @Answer(Created, { status: 201 })
  addSubmission(
    @User() user: CurrentUser,
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: submissionSchema }) body: SubmissionInput,
  ): Promise<Created> {
    return this.assignments.addSubmission(user.id, id, body);
  }

  @Roles('coordinator')
  @Post('assignments/:id/allocations')
  @HttpCode(204)
  @NoContent()
  allocate(
    @User() user: CurrentUser,
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: allocationSchema }) body: AllocationInput,
  ): Promise<void> {
    return this.assignments.allocate(user.id, id, body);
  }

  @Roles('coordinator')
  @Get('assignments/:id/final-marks.csv')
  @CsvFile()
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="final-marks.csv"')
  finalMarks(
    @User() user: CurrentUser,
    @Param('id', { schema: idSchema }) id: string,
  ): Promise<string> {
    return this.assignments.finalMarksCsv(user.id, id);
  }
}
