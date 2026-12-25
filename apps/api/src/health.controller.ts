import { Controller, Get, Inject } from '@nestjs/common';
import { Answer } from './answer.ts';
import { Public } from './auth/auth.guard.ts';
import { Health } from './contract.ts';
import { Db } from './db.ts';

@Controller('health')
export class HealthController {
  constructor(@Inject(Db) private readonly db: Db) {}

  @Public()
  @Get()
  @Answer(Health)
  async health(): Promise<Health> {
    await this.db.rows('select 1');
    return { status: 'ok' };
  }
}
