import type { LoanReader, LoanRow } from '../domain/loan-repo';

const recentWindowMs = 7 * 24 * 60 * 60 * 1000;

/** Return only public loan details, newest reservation first. */
export async function listLoans(
  reader: LoanReader,
  scope: { studentId: string } | { staff: true },
  now = Date.now()
): Promise<Omit<LoanRow, 'studentId'>[]> {
  const rows =
    'studentId' in scope
      ? await reader.listForStudent(scope.studentId)
      : await reader.listForStaff(new Date(now - recentWindowMs).toISOString());

  return rows
    .filter(row => !('studentId' in scope) || row.studentId === scope.studentId)
    .map(
      ({
        id,
        modelId,
        deviceId,
        status,
        reservedAt,
        dueDate,
        collectedAt,
        returnedAt,
        releasePending,
      }) => ({
        ...(releasePending && 'staff' in scope ? { releasePending: true } : {}),
        id,
        modelId,
        deviceId,
        status,
        reservedAt,
        dueDate,
        collectedAt,
        returnedAt,
      })
    );
}
