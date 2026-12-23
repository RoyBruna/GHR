import { hash } from '@node-rs/argon2';
import { generateUuidV7, validatePasswordPolicy } from '@ghr/shared';
import { createDatabase } from '../client';
import { withSystemContext } from '../context';
import { auditRepository } from '../repositories/audit.repository';
import { settingsRepository } from '../repositories/settings.repository';
import { usersRepository } from '../repositories/users.repository';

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

  const rawDemoPassword = process.env.SEED_DEMO_PASSWORD;
  const demoPassword =
    rawDemoPassword && rawDemoPassword.length > 0 ? rawDemoPassword : 'DevOperacion!2026#';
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
