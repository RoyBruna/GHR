import { describe, expect, it } from 'vitest';
import {
  assertHousekeepingStatusTransition,
  assertHousekeepingTaskTransition,
  assertRoomCleanForCheckIn,
  taskStatusToRoomHousekeepingStatus,
} from '../housekeeping';

describe('Housekeeping domain logic', () => {
  it('validates room and task transitions and maps task status to room status', () => {
    expect(() => assertHousekeepingStatusTransition('DIRTY', 'CLEANING')).not.toThrow();
    expect(() => assertHousekeepingStatusTransition('OUT_OF_ORDER', 'CLEANING')).toThrow();
    expect(() => assertHousekeepingTaskTransition('PENDING', 'IN_PROGRESS')).not.toThrow();
    expect(() => assertHousekeepingTaskTransition('INSPECTED', 'COMPLETED')).toThrow();

    expect(taskStatusToRoomHousekeepingStatus('PENDING')).toBe('DIRTY');
    expect(taskStatusToRoomHousekeepingStatus('IN_PROGRESS')).toBe('CLEANING');
    expect(taskStatusToRoomHousekeepingStatus('COMPLETED')).toBe('CLEAN');
    expect(taskStatusToRoomHousekeepingStatus('INSPECTED')).toBe('INSPECTED');
  });

  it('blocks check-in for out-of-order and uncleaned rooms unless overridden', () => {
    expect(() => assertRoomCleanForCheckIn('CLEAN', false)).not.toThrow();
    expect(() => assertRoomCleanForCheckIn('INSPECTED', false)).not.toThrow();
    expect(() => assertRoomCleanForCheckIn('DIRTY', false)).toThrow();
    expect(() => assertRoomCleanForCheckIn('CLEANING', false)).toThrow();
    expect(() => assertRoomCleanForCheckIn('DIRTY', true)).not.toThrow();
    expect(() => assertRoomCleanForCheckIn('OUT_OF_ORDER', true)).toThrow();
  });
});
