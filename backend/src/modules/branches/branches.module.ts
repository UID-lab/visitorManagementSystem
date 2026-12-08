import { Module } from '@nestjs/common';

// Branches: CRUD, gates, departments, meeting rooms, retention config,
// emergency-mode toggle (emits 'branch.emergency' to WebSocket + SQS).
@Module({})
export class BranchesModule {}
