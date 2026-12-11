export type LoanStatus =
  | 'reserved'
  | 'active'
  | 'returned'
  | 'cancelled'
  | 'overdue';

export type WaitlistStatus = 'waiting' | 'notified' | 'fulfilled' | 'cancelled';


export interface LoanReservation {
  id: string;
  userId: string;
  userEmail: string;
  userName: string;
  modelId: string;
  deviceId: string;
  assetTag: string;
  status: LoanStatus;
  reservedAt: string;
  pickupDeadline: string;
  pickedUpAt?: string | null;
  dueDate: string;
  returnedAt?: string | null;
  notes?: string;
  createdAt: string;
  updatedAt: string;
  _etag?: string;
}


export interface WaitlistSubscription {
  id: string;
  modelId: string;
  userId: string;
  userEmail: string;
  userName: string;
  status: WaitlistStatus;
  notifiedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  _etag?: string;
}
