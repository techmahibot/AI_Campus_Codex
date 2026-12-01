import type { Request, Response } from 'express';
import { planInput } from '../../validators/academic.ts';
import { createTaskProposal } from '../../services/planning.service.ts';
import { executeTaskProposal } from '../../agents/execution.agent.ts';
export async function proposePlan(req: Request, res: Response) {
  const { availableMinutes } = planInput.parse(req.body);
  res.status(201).json(await createTaskProposal(req.userId!, availableMinutes));
}
export async function confirmPlan(req: Request, res: Response) {
  res.json(await executeTaskProposal(req.userId!, String(req.params.id)));
}
