import { Body, Controller, Get, Header, HttpCode, Inject, Param, Post, Put, Redirect } from '@nestjs/common';
import { Answer, NoContent, RedirectToFile } from '../answer.ts';
import { idSchema } from '../assignments/assignments.schemas.ts';
import { Roles, User } from '../auth/auth.guard.ts';
import { type CurrentUser, Upload } from '../contract.ts';
import {
  type AttachmentUploadInput,
  attachmentUploadSchema,
  type UploadedInput,
  uploadedSchema,
} from './files.schemas.ts';
import { FilesService } from './files.service.ts';

@Controller('submissions/:id')
export class FilesController {
  constructor(@Inject(FilesService) private readonly files: FilesService) {}

  @Roles('coordinator')
  @Post('file-uploads')
  @Answer(Upload, { status: 201 })
  start(
    @User() user: CurrentUser,
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: attachmentUploadSchema }) body: AttachmentUploadInput,
  ): Promise<Upload> {
    return this.files.startAttachment(user.id, id, body.type, body.size);
  }

  @Roles('coordinator')
  @Put('file')
  @HttpCode(204)
  @NoContent()
  attach(
    @User() user: CurrentUser,
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: uploadedSchema }) body: UploadedInput,
  ): Promise<void> {
    return this.files.attach(user.id, id, body.uploadId);
  }

  @Roles('coordinator', 'marker')
  @Get('file')
  @Redirect()
  @Header('Cache-Control', 'no-store')
  @RedirectToFile()
  async open(@User() user: CurrentUser, @Param('id', { schema: idSchema }) id: string) {
    return { url: await this.files.attachmentUrl(user, id), statusCode: 302 };
  }
}
