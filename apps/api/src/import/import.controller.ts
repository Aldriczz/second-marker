import { Body, Controller, Get, Header, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { Answer, CsvFile } from '../answer.ts';
import { idSchema } from '../assignments/assignments.schemas.ts';
import { Roles, User } from '../auth/auth.guard.ts';
import { Created, type CurrentUser, ImportView, Upload } from '../contract.ts';
import {
  type ImportUploadInput,
  importUploadSchema,
  type UploadedInput,
  uploadedSchema,
} from '../files/files.schemas.ts';
import { ImportService } from './import.service.ts';

@Controller()
export class ImportController {
  constructor(@Inject(ImportService) private readonly imports: ImportService) {}

  @Roles('coordinator')
  @Post('assignments/:id/import-uploads')
  @Answer(Upload, { status: 201 })
  startUpload(
    @User() user: CurrentUser,
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: importUploadSchema }) body: ImportUploadInput,
  ): Promise<Upload> {
    return this.imports.startUpload(user.id, id, body.name, body.size);
  }

  @Roles('coordinator')
  @Post('assignments/:id/imports')
  @HttpCode(202)
  @Answer(Created, { status: 202 })
  create(
    @User() user: CurrentUser,
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: uploadedSchema }) body: UploadedInput,
  ): Promise<Created> {
    return this.imports.create(user.id, id, body.uploadId);
  }

  @Roles('coordinator')
  @Get('assignments/:id/imports')
  @Answer(ImportView)
  view(@User() user: CurrentUser, @Param('id', { schema: idSchema }) id: string): Promise<ImportView> {
    return this.imports.view(user.id, id);
  }

  @Roles('coordinator')
  @Get('assignments/:id/imports/:importId/rejected.csv')
  @CsvFile()
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="rejected-rows.csv"')
  rejected(
    @User() user: CurrentUser,
    @Param('id', { schema: idSchema }) id: string,
    @Param('importId', { schema: idSchema }) importId: string,
  ): Promise<string> {
    return this.imports.rejectionsCsv(user.id, id, importId);
  }
}
