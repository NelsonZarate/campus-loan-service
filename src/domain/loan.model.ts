/** Reservation lifecycle status. */
export type LoanStatus = 'RESERVED' | 'COLLECTED' | 'RETURNED' | 'CANCELLED' | 'OVERDUE';

/**
 * Domain Entity: LoanReservation.
 * Represents a 2-day device reservation made by a student.
 * Stored in `LoanDB` container `LoanReservations`.
 * Partition key in Cosmos DB: `/studentId`.
 * Uses Cosmos DB optimistic concurrency ETag for conflict detection.
 */
export interface LoanReservation {
  /** Unique identifier of the reservation document. */
  id: string;
  /** Auth0 subject identifier of the student who made the reservation. */
  studentId: string;
  /** Student email address for notifications. */
  studentEmail?: string;
  /** Student display name. */
  studentName?: string;
  /** Reference to DeviceModel.modelId being reserved. */
  modelId: string;
  /** Reference to PhysicalDevice.id allocated for this loan. */
  deviceId: string;
  /** Campus asset tag of the allocated physical unit. */
  assetTag: string;
  /** Current reservation lifecycle status. */
  status: LoanStatus;
  /** ISO 8601 timestamp when the reservation was created. */
  reservedAt: string;
  /** ISO 8601 timestamp when staff recorded physical collection. */
  collectedAt: string | null;
  /** ISO 8601 return date, two days after reservation. */
  dueDate: string;
  /** ISO 8601 timestamp when staff recorded physical return. */
  returnedAt: string | null;
  /** Physical return recorded, awaiting confirmation from Catalogue. */
  releasePending?: boolean;
  /** Optional staff notes about the loan. */
  notes?: string;
  /** ISO 8601 creation timestamp. */
  createdAt: string;
  /** ISO 8601 last update timestamp. */
  updatedAt: string;
  /** Cosmos DB optimistic concurrency ETag (maps to _etag in storage). */
  etag?: string;
}
