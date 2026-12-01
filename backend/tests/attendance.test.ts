import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attendanceEligibility } from '../src/algorithms/attendance.ts';

test('attendance eligibility excludes excused records and estimates consecutive attendance needed', () => {
  assert.deepEqual(attendanceEligibility(6, 8, 75), { percentage: 75, eligibleSessions: 8, presentSessions: 6, targetPercentage: 75, eligible: true, consecutiveSessionsNeeded: 0 });
  assert.deepEqual(attendanceEligibility(5, 8, 75), { percentage: 62.5, eligibleSessions: 8, presentSessions: 5, targetPercentage: 75, eligible: false, consecutiveSessionsNeeded: 4 });
  assert.equal(attendanceEligibility(2, 3, 100).consecutiveSessionsNeeded, null);
  assert.equal(attendanceEligibility(0, 0, 75).eligible, null);
  assert.throws(() => attendanceEligibility(4, 3, 75), RangeError);
});
