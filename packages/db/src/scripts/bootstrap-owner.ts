import { hash } from '@node-rs/argon2';
import { generateUuidV7, validatePasswordPolicy } from '@ghr/shared';
import { createDatabase } from '../client';
import { withSystemContext } from '../context';
import { auditRepository } from '../repositories/audit.repository';
import { settingsRepository } from '../repositories/settings.repository';
import { usersRepository } from '../repositories/users.repository';
import { loadRootEnv } from './load-env';

loadRootEnv();

const DEFAULT_AREAS = [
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
  const url = process.env.DATABASE_URL_MIGRATIONS ?? process.env.DATABASE_URL;
  const email = process.env.BOOTSTRAP_OWNER_EMAIL?.trim().toLowerCase();
  const rawName = process.env.BOOTSTRAP_OWNER_NAME?.trim();
  const fullName = rawName && rawName.length > 0 ? rawName : 'Administrador General';
  const password = process.env.BOOTSTRAP_OWNER_PASSWORD;

  if (!url) {
    throw new Error('DATABASE_URL must be configured.');
  }
  if (!email || !password) {
    throw new Error('BOOTSTRAP_OWNER_EMAIL and BOOTSTRAP_OWNER_PASSWORD must be configured.');
  }

  const policy = validatePasswordPolicy(password, { email, hotelName: 'GHR' });
  if (!policy.valid) {
    throw new Error(`Invalid bootstrap password: ${policy.violations.join(' ')}`);
  }

  const handle = createDatabase(url);
  try {
    await withSystemContext(handle.db, async (tx) => {
      const existingUsers = await usersRepository.countAllUsers(tx);
      if (existingUsers > 0) {
        throw new Error('Bootstrap aborted: users already exist in the database.');
      }

      const existingSettings = await settingsRepository.getHotelSettings(tx);
      if (!existingSettings) {
        await settingsRepository.createInitialHotelSettings(tx, {
          name: 'GHR Hotel',
          address: 'Dirección a configurar',
          maxGuestCapacity: 120,
          totalRooms: 60,
          timezone: 'America/Argentina/Buenos_Aires',
          currencyCode: 'ARS',
        });
      }

      const existingAreas = await settingsRepository.listWorkAreas(tx, true);
      let adminAreaId: string | null = null;
      if (existingAreas.length === 0) {
        for (const area of DEFAULT_AREAS) {
          const created = await settingsRepository.createWorkArea(tx, area);
          if (area.code === 'ADMIN') {
            adminAreaId = created.id;
          }
        }
      } else {
        adminAreaId = existingAreas.find((a) => a.code === 'ADMIN')?.id ?? null;
      }

      const passwordHash = await hash(password, {
        memoryCost: 65536,
        timeCost: 3,
        parallelism: 1,
        outputLen: 32,
      });

      const owner = await usersRepository.create(tx, {
        email,
        fullName,
        role: 'OWNER',
        status: 'ACTIVE',
        passwordHash,
        primaryAreaId: adminAreaId,
      });

      await auditRepository.append(tx, {
        actorId: owner.user.id,
        actorRole: 'OWNER',
        action: 'OWNER_BOOTSTRAPPED',
        entityType: 'user',
        entityId: owner.user.id,
        requestId: generateUuidV7(),
        metadata: { email: owner.user.email },
      });

      console.log(`Initial OWNER created: ${owner.user.email} (${owner.user.id})`);
    });
  } finally {
    await handle.close();
  }
}

main().catch((error: unknown) => {
  console.error('Bootstrap failed:', error);
  process.exit(1);
});
