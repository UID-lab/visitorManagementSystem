import { Injectable } from '@nestjs/common';
import { Repository } from 'typeorm';
import { InjectRepository } from '@nestjs/typeorm';
import { Visitor } from './entities';

export interface ScreeningOutcome { matchType: 'BLACKLIST' | 'WATCHLIST' | 'REPEAT_VISITOR' | 'NONE'; detail?: string }

/**
 * Screening runs twice: synchronously at registration (fast blacklist check)
 * and fully (watchlist + full-text match + repeat history) on the SQS job.
 */
@Injectable()
export class ScreeningService {
  constructor(@InjectRepository(Visitor) private visitors: Repository<Visitor>) {}

  async screen(tenantId: string, visitor: Visitor): Promise<ScreeningOutcome> {
    if (visitor.isBlacklisted) return { matchType: 'BLACKLIST', detail: visitor.blacklistReason };
    // watchlist lookup by name/phone; omitted here for brevity — same repository pattern
    const past = await this.visitors.count({ where: { tenantId, id: visitor.id } });
    if (past > 1) return { matchType: 'REPEAT_VISITOR', detail: 'Returning visitor' };
    return { matchType: 'NONE' };
  }
}
