export type AttendanceEligibility = {
  percentage: number | null;
  eligibleSessions: number;
  presentSessions: number;
  targetPercentage: number;
  eligible: boolean | null;
  consecutiveSessionsNeeded: number | null;
};

export function attendanceEligibility(present: number, eligibleSessions: number, targetPercentage: number): AttendanceEligibility {
  if (!Number.isInteger(present) || !Number.isInteger(eligibleSessions) || !Number.isInteger(targetPercentage) || present < 0 || eligibleSessions < 0 || present > eligibleSessions || targetPercentage < 1 || targetPercentage > 100) {
    throw new RangeError('Attendance counts and target percentage are invalid.');
  }
  if (eligibleSessions === 0) return { percentage: null, eligibleSessions, presentSessions: present, targetPercentage, eligible: null, consecutiveSessionsNeeded: null };
  const percentage = Math.round(present / eligibleSessions * 1000) / 10;
  const eligible = present * 100 >= targetPercentage * eligibleSessions;
  const consecutiveSessionsNeeded = eligible ? 0 : targetPercentage === 100 ? null : Math.max(1, Math.ceil((targetPercentage * eligibleSessions - present * 100) / (100 - targetPercentage)));
  return { percentage, eligibleSessions, presentSessions: present, targetPercentage, eligible, consecutiveSessionsNeeded };
}
