import { ChallengePlan } from '../../models/ChallengePlan';
import { AppError } from '../../common/errors/AppError';
import { AuditService } from '../audit/audit.service';
import { CreateChallengePlanInput, UpdateChallengePlanInput } from './challenges.validation';

export const ChallengesService = {
  async listAll() {
    return ChallengePlan.find().sort({ accountSize: 1, sortOrder: 1 });
  },

  async create(input: CreateChallengePlanInput, adminId: string) {
    const plan = await ChallengePlan.create(input);

    await AuditService.log({
      actorId: adminId,
      actorRole: 'admin',
      action: 'challenges.plan_created',
      targetType: 'ChallengePlan',
      targetId: String(plan._id),
      metadata: { ...input },
    });

    return plan;
  },

  async update(planId: string, input: UpdateChallengePlanInput, adminId: string) {
    const plan = await ChallengePlan.findByIdAndUpdate(planId, input, { new: true });
    if (!plan) throw AppError.notFound('Challenge plan not found');

    await AuditService.log({
      actorId: adminId,
      actorRole: 'admin',
      action: 'challenges.plan_updated',
      targetType: 'ChallengePlan',
      targetId: planId,
      metadata: { ...input },
    });

    return plan;
  },

  async setActive(planId: string, isActive: boolean, adminId: string) {
    const plan = await ChallengePlan.findByIdAndUpdate(planId, { isActive }, { new: true });
    if (!plan) throw AppError.notFound('Challenge plan not found');

    await AuditService.log({
      actorId: adminId,
      actorRole: 'admin',
      action: isActive ? 'challenges.plan_activated' : 'challenges.plan_deactivated',
      targetType: 'ChallengePlan',
      targetId: planId,
      metadata: {},
    });

    return plan;
  },
};
