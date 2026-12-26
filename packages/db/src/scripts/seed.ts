import { hash } from '@node-rs/argon2';
import {
  buildShiftInterval,
  generateUuidV7,
  getIsoWeekRange,
  getTodayDateOnlyInTimeZone,
  shiftDateOnly,
  validatePasswordPolicy,
} from '@ghr/shared';
import { createDatabase } from '../client';
import { withSystemContext } from '../context';
import { auditRepository } from '../repositories/audit.repository';
import { guestsRepository } from '../repositories/guests.repository';
import { housekeepingRepository } from '../repositories/housekeeping.repository';
import { reportsRepository } from '../repositories/reports.repository';
import { reservationsRepository } from '../repositories/reservations.repository';
import { roomsRepository } from '../repositories/rooms.repository';
import { settingsRepository } from '../repositories/settings.repository';
import { shiftsRepository } from '../repositories/shifts.repository';
import { usersRepository } from '../repositories/users.repository';
import { loadRootEnv } from './load-env';

loadRootEnv();

const DEMO_AREAS = [
  { code: 'RECEPTION', name: 'Recepción', colorHex: '#1E3A5F', isFrontDesk: true, displayOrder: 1 },
  {
    code: 'HOUSEKEEPING',
    name: 'Housekeeping',
    colorHex: '#0F766E',
    isFrontDesk: false,
    displayOrder: 2,
  },
  { code: 'KITCHEN', name: 'Cocina', colorHex: '#B45309', isFrontDesk: false, displayOrder: 3 },
  {
    code: 'MAINTENANCE',
    name: 'Mantenimiento',
    colorHex: '#4B5563',
    isFrontDesk: false,
    displayOrder: 4,
  },
  {
    code: 'ADMIN',
    name: 'Administración',
    colorHex: '#334155',
    isFrontDesk: false,
    displayOrder: 5,
  },
];

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to run development seed in production.');
  }

  const url = process.env.DATABASE_URL_MIGRATIONS ?? process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL must be configured.');
  }

  const demoPassword = process.env.SEED_DEMO_PASSWORD;
  if (!demoPassword || demoPassword.length === 0) {
    throw new Error('SEED_DEMO_PASSWORD environment variable must be set before running seed.');
  }
  const policy = validatePasswordPolicy(demoPassword);
  if (!policy.valid) {
    throw new Error(`SEED_DEMO_PASSWORD violates policy: ${policy.violations.join(' ')}`);
  }

  const passwordHash = await hash(demoPassword, {
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
    outputLen: 32,
  });

  const handle = createDatabase(url);
  try {
    await withSystemContext(handle.db, async (tx) => {
      const existingSettings = await settingsRepository.getHotelSettings(tx);
      if (!existingSettings) {
        await settingsRepository.createInitialHotelSettings(tx, {
          name: 'GHR Grand Hotel',
          address: 'Av. Libertador 1450, CABA',
          maxGuestCapacity: 130,
          totalRooms: 62,
          timezone: 'America/Argentina/Buenos_Aires',
          currencyCode: 'ARS',
        });
      }

      const areaIds = new Map<string, string>();
      for (const area of DEMO_AREAS) {
        const existing = await settingsRepository.findWorkAreaByCode(tx, area.code);
        if (existing) {
          areaIds.set(area.code, existing.id);
        } else {
          const created = await settingsRepository.createWorkArea(tx, area);
          areaIds.set(area.code, created.id);
        }
      }

      const demoUsers = [
        {
          email: 'owner@ghr.local',
          fullName: 'Roy Bruna',
          phone: '+54 11 4000-0001',
          role: 'OWNER' as const,
          primaryAreaCode: 'ADMIN',
          managedAreaCodes: [] as string[],
        },
        {
          email: 'manager@ghr.local',
          fullName: 'Lucía Fernández',
          phone: '+54 11 4000-0002',
          role: 'MANAGER' as const,
          primaryAreaCode: 'RECEPTION',
          managedAreaCodes: ['RECEPTION', 'HOUSEKEEPING'],
        },
        {
          email: 'recepcion@ghr.local',
          fullName: 'Sofía Morales',
          phone: '+54 11 4000-0003',
          role: 'EMPLOYEE' as const,
          primaryAreaCode: 'RECEPTION',
          managedAreaCodes: [] as string[],
        },
        {
          email: 'housekeeping@ghr.local',
          fullName: 'Carlos Pereyra',
          phone: '+54 11 4000-0004',
          role: 'EMPLOYEE' as const,
          primaryAreaCode: 'HOUSEKEEPING',
          managedAreaCodes: [] as string[],
        },
        {
          email: 'cocina@ghr.local',
          fullName: 'Valeria Gómez',
          phone: '+54 11 4000-0005',
          role: 'EMPLOYEE' as const,
          primaryAreaCode: 'KITCHEN',
          managedAreaCodes: [] as string[],
        },
      ];

      for (const demo of demoUsers) {
        const existing = await usersRepository.findByEmail(tx, demo.email);
        if (existing) continue;

        const primaryAreaId = areaIds.get(demo.primaryAreaCode) ?? null;
        const areaAssignments = demo.managedAreaCodes
          .map((code) => areaIds.get(code))
          .filter((id): id is string => Boolean(id))
          .map((areaId) => ({ areaId, isAreaManager: true }));

        await usersRepository.create(tx, {
          email: demo.email,
          fullName: demo.fullName,
          phone: demo.phone,
          role: demo.role,
          status: 'ACTIVE',
          passwordHash,
          primaryAreaId,
          areaAssignments,
        });
      }

      const ownerUser = await usersRepository.findByEmail(tx, 'owner@ghr.local');
      const receptionUser = await usersRepository.findByEmail(tx, 'recepcion@ghr.local');
      const housekeepingUser = await usersRepository.findByEmail(tx, 'housekeeping@ghr.local');
      const kitchenUser = await usersRepository.findByEmail(tx, 'cocina@ghr.local');
      const receptionAreaId = areaIds.get('RECEPTION');
      const housekeepingAreaId = areaIds.get('HOUSEKEEPING');
      const kitchenAreaId = areaIds.get('KITCHEN');

      if (
        ownerUser &&
        receptionUser &&
        housekeepingUser &&
        kitchenUser &&
        receptionAreaId &&
        housekeepingAreaId &&
        kitchenAreaId
      ) {
        const tz = 'America/Argentina/Buenos_Aires';
        const today = getTodayDateOnlyInTimeZone(tz);
        const week = getIsoWeekRange(today);
        const existingWeekShifts = await shiftsRepository.listByRange(tx, {
          from: week.startDate,
          to: week.endDate,
        });

        if (existingWeekShifts.length === 0) {
          const sampleDefs = [
            {
              workDate: week.days[0] ?? today,
              startTime: '22:00',
              endTime: '06:00',
              areaId: receptionAreaId,
              employeeId: receptionUser.user.id,
              notes: 'Turno nocturno recepción (cruza medianoche)',
            },
            {
              workDate: week.days[1] ?? today,
              startTime: '07:00',
              endTime: '15:00',
              areaId: housekeepingAreaId,
              employeeId: housekeepingUser.user.id,
              notes: 'Limpieza piso 1 y 2',
            },
            {
              workDate: week.days[2] ?? today,
              startTime: '06:00',
              endTime: '14:00',
              areaId: kitchenAreaId,
              employeeId: kitchenUser.user.id,
              notes: 'Servicio de desayuno',
            },
          ];

          for (const item of sampleDefs) {
            const interval = buildShiftInterval(item.workDate, item.startTime, item.endTime, tz);
            await shiftsRepository.create(tx, {
              workDate: item.workDate,
              startsAt: interval.startsAt,
              endsAt: interval.endsAt,
              areaId: item.areaId,
              employeeId: item.employeeId,
              status: 'SCHEDULED',
              notes: item.notes,
              actorId: ownerUser.user.id,
            });
          }
        }
      }

      const defaultChecklists = [
        {
          code: 'RECEPTION',
          name: 'Cierre de turno — Recepción',
          description: 'Verificación obligatoria al finalizar guardia de mostrador.',
          items: [
            { label: 'Caja cerrada y arqueada', isRequired: true, sortOrder: 0 },
            { label: 'Check-ins y check-outs registrados', isRequired: true, sortOrder: 1 },
            { label: 'Novedades informadas al turno entrante', isRequired: true, sortOrder: 2 },
            { label: 'Llaves y tarjetas maestras verificadas', isRequired: false, sortOrder: 3 },
          ],
        },
        {
          code: 'HOUSEKEEPING',
          name: 'Cierre de turno — Housekeeping',
          description: 'Control de habitaciones y stock de amenities.',
          items: [
            { label: 'Habitaciones asignadas terminadas', isRequired: true, sortOrder: 0 },
            { label: 'Insumos y blanquería repuestos', isRequired: true, sortOrder: 1 },
            { label: 'Daños o fallas reportadas a mantenimiento', isRequired: false, sortOrder: 2 },
          ],
        },
        {
          code: 'KITCHEN',
          name: 'Cierre de turno — Cocina',
          description: 'Higiene, cadena de frío e inventario básico.',
          items: [
            { label: 'Cocina limpia y desinfectada', isRequired: true, sortOrder: 0 },
            { label: 'Control de temperatura de heladeras', isRequired: true, sortOrder: 1 },
            { label: 'Faltantes de insumos informados', isRequired: false, sortOrder: 2 },
          ],
        },
        {
          code: 'MAINTENANCE',
          name: 'Cierre de turno — Mantenimiento',
          description: 'Registro de órdenes de trabajo y seguridad.',
          items: [
            {
              label: 'Órdenes prioritarias completadas o derivadas',
              isRequired: true,
              sortOrder: 0,
            },
            { label: 'Herramientas guardadas en pañol', isRequired: true, sortOrder: 1 },
          ],
        },
      ];

      for (const tpl of defaultChecklists) {
        const targetAreaId = areaIds.get(tpl.code);
        if (!targetAreaId) continue;
        const existingTpl = await reportsRepository.findActiveChecklistTemplateByArea(
          tx,
          targetAreaId,
        );
        if (!existingTpl) {
          await reportsRepository.replaceAreaChecklistTemplate(tx, targetAreaId, {
            name: tpl.name,
            description: tpl.description,
            items: tpl.items,
          });
        }
      }

      const existingRoomsCount = await roomsRepository.countActive(tx);
      if (existingRoomsCount === 0 && ownerUser) {
        const roomDefs = [
          {
            roomNumber: '101',
            floorOrWing: 'Piso 1',
            roomType: 'DOUBLE' as const,
            maxCapacity: 2,
            status: 'OCCUPIED' as const,
          },
          {
            roomNumber: '102',
            floorOrWing: 'Piso 1',
            roomType: 'TWIN' as const,
            maxCapacity: 2,
            status: 'RESERVED' as const,
          },
          {
            roomNumber: '103',
            floorOrWing: 'Piso 1',
            roomType: 'SINGLE' as const,
            maxCapacity: 1,
            status: 'AVAILABLE' as const,
          },
          {
            roomNumber: '104',
            floorOrWing: 'Piso 1',
            roomType: 'DOUBLE' as const,
            maxCapacity: 2,
            status: 'AVAILABLE' as const,
          },
          {
            roomNumber: '201',
            floorOrWing: 'Piso 2',
            roomType: 'TRIPLE' as const,
            maxCapacity: 3,
            status: 'AVAILABLE' as const,
          },
          {
            roomNumber: '202',
            floorOrWing: 'Piso 2',
            roomType: 'DOUBLE' as const,
            maxCapacity: 2,
            status: 'AVAILABLE' as const,
          },
          {
            roomNumber: '203',
            floorOrWing: 'Piso 2',
            roomType: 'TWIN' as const,
            maxCapacity: 2,
            status: 'AVAILABLE' as const,
          },
          {
            roomNumber: '204',
            floorOrWing: 'Piso 2',
            roomType: 'SINGLE' as const,
            maxCapacity: 1,
            status: 'MAINTENANCE' as const,
            notes: 'Revisión de aire acondicionado',
          },
          {
            roomNumber: '301',
            floorOrWing: 'Piso 3',
            roomType: 'SUITE' as const,
            maxCapacity: 3,
            status: 'OCCUPIED' as const,
          },
          {
            roomNumber: '302',
            floorOrWing: 'Piso 3',
            roomType: 'SUITE' as const,
            maxCapacity: 2,
            status: 'AVAILABLE' as const,
          },
          {
            roomNumber: '303',
            floorOrWing: 'Piso 3',
            roomType: 'FAMILY' as const,
            maxCapacity: 4,
            status: 'AVAILABLE' as const,
          },
          {
            roomNumber: '304',
            floorOrWing: 'Piso 3',
            roomType: 'FAMILY' as const,
            maxCapacity: 4,
            status: 'AVAILABLE' as const,
          },
        ];

        const roomByNumber = new Map<string, string>();
        for (const r of roomDefs) {
          const created = await roomsRepository.create(tx, r);
          roomByNumber.set(r.roomNumber, created.id);
        }

        const guestDefs = [
          {
            fullName: 'Diego Alvarez',
            documentType: 'DNI' as const,
            documentNumber: '32456789',
            nationality: 'AR',
            email: 'diego.alvarez@example.test',
            phone: '+54 9 11 5555-1001',
          },
          {
            fullName: 'Camila Rocha',
            documentType: 'PASSPORT' as const,
            documentNumber: 'UY884120',
            nationality: 'UY',
            email: 'camila.rocha@example.test',
            phone: '+598 99 555 102',
          },
          {
            fullName: 'Matías Soto',
            documentType: 'PASSPORT' as const,
            documentNumber: 'CL772019',
            nationality: 'CL',
            email: 'matias.soto@example.test',
            phone: '+56 9 5555 1030',
          },
          {
            fullName: 'Fernanda Lima',
            documentType: 'PASSPORT' as const,
            documentNumber: 'BR554901',
            nationality: 'BR',
            email: 'fernanda.lima@example.test',
            phone: '+55 11 95555-1040',
          },
          {
            fullName: 'Javier Ortega',
            documentType: 'PASSPORT' as const,
            documentNumber: 'ES441928',
            nationality: 'ES',
            email: 'javier.ortega@example.test',
            phone: '+34 600 555 105',
          },
          {
            fullName: 'Hannah Brooks',
            documentType: 'PASSPORT' as const,
            documentNumber: 'US991024',
            nationality: 'US',
            email: 'hannah.brooks@example.test',
            phone: '+1 305 555 0106',
          },
        ];

        const createdGuests: string[] = [];
        for (const g of guestDefs) {
          const created = await guestsRepository.create(tx, g);
          createdGuests.push(created.id);
        }

        const tz = 'America/Argentina/Buenos_Aires';
        const today = getTodayDateOnlyInTimeZone(tz);
        const yesterday = shiftDateOnly(today, -1);
        const inTwoDays = shiftDateOnly(today, 2);
        const inThreeDays = shiftDateOnly(today, 3);
        const inFiveDays = shiftDateOnly(today, 5);
        const now = new Date();

        const r101 = roomByNumber.get('101');
        const r102 = roomByNumber.get('102');
        const r201 = roomByNumber.get('201');
        const r301 = roomByNumber.get('301');
        const r303 = roomByNumber.get('303');
        const [g0, g1, g2, g3, g4] = createdGuests;

        if (r101 && r102 && r201 && r301 && r303 && g0 && g1 && g2 && g3 && g4) {
          const res1 = await reservationsRepository.create(tx, {
            guestId: g0,
            roomId: r101,
            checkInDate: yesterday,
            checkOutDate: inTwoDays,
            guestsCount: 2,
            paymentMethod: 'TRANSFER',
            paymentStatus: 'PENDING',
            totalAmountCents: 24_000_000,
            paidAmountCents: 0,
            currencyCode: 'ARS',
            createdBy: ownerUser.user.id,
          });
          await reservationsRepository.transitionStatus(tx, res1.id, {
            status: 'CHECKED_IN',
            expectedVersion: res1.version,
            actualCheckInAt: now,
          });
          await reservationsRepository.recordPayment(tx, {
            reservationId: res1.id,
            amountCents: 24_000_000,
            currencyCode: 'ARS',
            paymentMethod: 'TRANSFER',
            reference: 'TRF-DEMO-001',
            recordedBy: ownerUser.user.id,
            receivedAt: now,
          });

          const res2 = await reservationsRepository.create(tx, {
            guestId: g1,
            roomId: r301,
            checkInDate: today,
            checkOutDate: inThreeDays,
            guestsCount: 2,
            paymentMethod: 'CREDIT',
            paymentStatus: 'PENDING',
            totalAmountCents: 36_000_000,
            paidAmountCents: 0,
            currencyCode: 'ARS',
            createdBy: ownerUser.user.id,
          });
          await reservationsRepository.transitionStatus(tx, res2.id, {
            status: 'CHECKED_IN',
            expectedVersion: res2.version,
            actualCheckInAt: now,
          });
          await reservationsRepository.recordPayment(tx, {
            reservationId: res2.id,
            amountCents: 18_000_000,
            currencyCode: 'ARS',
            paymentMethod: 'CREDIT',
            reference: 'AUTH-4412',
            recordedBy: ownerUser.user.id,
            receivedAt: now,
          });

          await reservationsRepository.create(tx, {
            guestId: g2,
            roomId: r102,
            checkInDate: today,
            checkOutDate: inTwoDays,
            guestsCount: 1,
            paymentMethod: 'DEBIT',
            paymentStatus: 'PENDING',
            totalAmountCents: 16_000_000,
            paidAmountCents: 0,
            currencyCode: 'ARS',
            createdBy: ownerUser.user.id,
          });

          const res4 = await reservationsRepository.create(tx, {
            guestId: g3,
            roomId: r303,
            checkInDate: inTwoDays,
            checkOutDate: inFiveDays,
            guestsCount: 4,
            paymentMethod: 'TRANSFER',
            paymentStatus: 'PENDING',
            totalAmountCents: 45_000_000,
            paidAmountCents: 0,
            currencyCode: 'ARS',
            createdBy: ownerUser.user.id,
          });
          await reservationsRepository.recordPayment(tx, {
            reservationId: res4.id,
            amountCents: 15_000_000,
            currencyCode: 'ARS',
            paymentMethod: 'TRANSFER',
            reference: 'SENIA-9921',
            recordedBy: ownerUser.user.id,
            receivedAt: new Date(now.getTime() - 86_400_000),
          });

          const res5 = await reservationsRepository.create(tx, {
            guestId: g4,
            roomId: r201,
            checkInDate: shiftDateOnly(today, -3),
            checkOutDate: yesterday,
            guestsCount: 2,
            paymentMethod: 'CASH',
            paymentStatus: 'PENDING',
            totalAmountCents: 20_000_000,
            paidAmountCents: 0,
            currencyCode: 'ARS',
            createdBy: ownerUser.user.id,
          });
          await reservationsRepository.transitionStatus(tx, res5.id, {
            status: 'CHECKED_IN',
            expectedVersion: res5.version,
            actualCheckInAt: new Date(now.getTime() - 3 * 86_400_000),
          });
          await reservationsRepository.transitionStatus(tx, res5.id, {
            status: 'CHECKED_OUT',
            expectedVersion: res5.version + 1,
            actualCheckOutAt: new Date(now.getTime() - 86_400_000),
          });
          await reservationsRepository.recordPayment(tx, {
            reservationId: res5.id,
            amountCents: 20_000_000,
            currencyCode: 'ARS',
            paymentMethod: 'CASH',
            reference: 'CAJA-YEST-01',
            recordedBy: ownerUser.user.id,
            receivedAt: new Date(now.getTime() - 86_400_000),
          });
        }
      }

      const hkToday = getTodayDateOnlyInTimeZone('America/Argentina/Buenos_Aires');
      const existingTodayTasks = await housekeepingRepository.listTasks(tx, hkToday);
      if (existingTodayTasks.length === 0) {
        const hkUser = await usersRepository.findByEmail(tx, 'housekeeping@ghr.local');
        const allRooms = await roomsRepository.list(tx);
        const room201 = allRooms.find((r) => r.roomNumber === '201');
        const room102 = allRooms.find((r) => r.roomNumber === '102');
        if (room201) {
          await roomsRepository.updateHousekeepingStatus(tx, room201.id, 'DIRTY');
          await housekeepingRepository.createTask(tx, {
            roomId: room201.id,
            taskDate: hkToday,
            priority: 'URGENT',
            assignedTo: hkUser?.user.id ?? null,
            notes: 'Limpieza profunda post check-out (prioridad llegada de la tarde).',
          });
        }
        if (room102) {
          await roomsRepository.updateHousekeepingStatus(tx, room102.id, 'CLEANING');
          const task = await housekeepingRepository.createTask(tx, {
            roomId: room102.id,
            taskDate: hkToday,
            priority: 'NORMAL',
            assignedTo: hkUser?.user.id ?? null,
            notes: 'Repaso diario y reposición de amenities.',
          });
          await housekeepingRepository.updateTaskWithOcc(tx, task.id, {
            status: 'IN_PROGRESS',
            startedAt: new Date(),
            expectedVersion: task.version,
          });
        }
      }

      await auditRepository.append(tx, {
        action: 'DEV_SEED_APPLIED',
        entityType: 'system',
        requestId: generateUuidV7(),
        metadata: { environment: process.env.NODE_ENV ?? 'development' },
      });
    });

    console.log('Development seed completed.');
    console.log(
      'Demo accounts: owner@ghr.local | manager@ghr.local | recepcion@ghr.local | housekeeping@ghr.local | cocina@ghr.local',
    );
  } finally {
    await handle.close();
  }
}

main().catch((error: unknown) => {
  console.error('Seed failed:', error);
  process.exit(1);
});
