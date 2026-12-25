import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AccountsController } from './accounts/accounts.controller.ts';
import { AccountsService } from './accounts/accounts.service.ts';
import { AllocationController } from './allocation/allocation.controller.ts';
import { AllocationService } from './allocation/allocation.service.ts';
import { AnalysisController } from './analysis/analysis.controller.ts';
import { AnalysisService } from './analysis/analysis.service.ts';
import { AssignmentsController } from './assignments/assignments.controller.ts';
import { AssignmentsService } from './assignments/assignments.service.ts';
import { AuthController } from './auth/auth.controller.ts';
import { AuthGuard } from './auth/auth.guard.ts';
import { AuthService } from './auth/auth.service.ts';
import { Limits } from './auth/limits.ts';
import { Db } from './db.ts';
import { FilesController } from './files/files.controller.ts';
import { FilesService } from './files/files.service.ts';
import { Storage } from './files/storage.ts';
import { HealthController } from './health.controller.ts';
import { ImportController } from './import/import.controller.ts';
import { ImportService } from './import/import.service.ts';
import { LiveController } from './live/live.controller.ts';
import { LiveService } from './live/live.service.ts';
import { MarkingController } from './marking/marking.controller.ts';
import { MarkingService } from './marking/marking.service.ts';
import { JobQueue } from './queue.ts';
import { Redis } from './redis.ts';
import { Telemetry } from './telemetry/telemetry.ts';

@Module({
  controllers: [
    HealthController,
    AuthController,
    AccountsController,
    AssignmentsController,
    ImportController,
    FilesController,
    AllocationController,
    MarkingController,
    AnalysisController,
    LiveController,
  ],
  providers: [
    Db,
    JobQueue,
    Redis,
    Limits,
    AuthService,
    AccountsService,
    AssignmentsService,
    Storage,
    FilesService,
    ImportService,
    AllocationService,
    MarkingService,
    AnalysisService,
    LiveService,
    Telemetry,
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class AppModule {}
