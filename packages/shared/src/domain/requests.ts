import type { RequestStatus, RequestType } from '../enums';

export function isShiftMutationRequestType(type: RequestType): boolean {
  return type === 'SHIFT_SWAP' || type === 'SHIFT_COVER';
}

export function isUnavailabilityRequestType(type: RequestType): boolean {
  return type === 'LEAVE' || type === 'UNAVAILABILITY';
}

export function canTransitionRequestStatus(from: RequestStatus, to: RequestStatus): boolean {
  if (from !== 'PENDING') {
    return false;
  }
  return to === 'APPROVED' || to === 'REJECTED' || to === 'CANCELLED';
}
