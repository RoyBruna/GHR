import { hash } from '@node-rs/argon2';
import {
  buildShiftInterval,
  generateUuidV7,
  getIsoWeekRange,
  getTodayDateOnlyInTimeZone,
  validatePasswordPolicy,
} from '@ghr/shared';
import { createDatabase } from '../client';
import { withSystemContext } from '../context';
import { auditRepository } from '../repositories/audit.repository';
import { reportsRepository } from '../repositories/reports.repository';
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
          fullName: 'Martín Herrera',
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
