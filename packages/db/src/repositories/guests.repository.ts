import { createHash } from 'node:crypto';
import type { DocumentType, GuestDto, ListGuestsQuery, PaginatedResult } from '@ghr/shared';
import { AppError, ERROR_CODES, generateUuidV7, normalizeDocumentNumber } from '@ghr/shared';
import { and, asc, count, eq, ilike, isNull, or } from 'drizzle-orm';
import type { DbExecutor } from '../client';
import { guests } from '../schema/tables';

export function hashGuestDocument(rawDocument: string): string {
  const normalized = normalizeDocumentNumber(rawDocument);
  return createHash('sha256').update(normalized).digest('hex');
}

export function mapGuestToDto(row: typeof guests.$inferSelect): GuestDto {
  return {
    id: row.id,
    fullName: row.fullName,
    documentType: row.documentType,
    documentNumber: row.documentNumber,
    nationality: row.nationality.trim().toUpperCase(),
    email: row.email,
    phone: row.phone,
    notes: row.notes,
    anonymizedAt: row.anonymizedAt ? row.anonymizedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export const guestsRepository = {
  async list(db: DbExecutor, query: ListGuestsQuery): Promise<PaginatedResult<GuestDto>> {
    const conditions = [isNull(guests.deletedAt)];

    if (!query.includeAnonymized) {
      conditions.push(isNull(guests.anonymizedAt));
    }
    if (query.nationality) {
      conditions.push(eq(guests.nationality, query.nationality.toUpperCase()));
    }
    if (query.search) {
      const pattern = `%${query.search}%`;
      const cond = or(
        ilike(guests.fullName, pattern),
        ilike(guests.documentNumber, pattern),
        ilike(guests.email, pattern),
      );
      if (cond) {
        conditions.push(cond);
      }
    }

    const whereClause = and(...conditions);
    const [totalRow] = await db.select({ value: count() }).from(guests).where(whereClause);
    const totalItems = totalRow?.value ?? 0;
    const offset = (query.page - 1) * query.pageSize;

    const rows = await db
      .select()
      .from(guests)
      .where(whereClause)
      .orderBy(asc(guests.fullName))
      .limit(query.pageSize)
      .offset(offset);

    return {
      items: rows.map(mapGuestToDto),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / query.pageSize)),
      },
    };
  },

  async findById(db: DbExecutor, id: string): Promise<typeof guests.$inferSelect | null> {
    const [row] = await db
      .select()
      .from(guests)
      .where(and(eq(guests.id, id), isNull(guests.deletedAt)))
      .limit(1);
    return row ?? null;
  },

  async findByDocumentHash(
    db: DbExecutor,
    documentHash: string,
  ): Promise<typeof guests.$inferSelect | null> {
    const [row] = await db
      .select()
      .from(guests)
      .where(
        and(
          eq(guests.documentHash, documentHash),
          isNull(guests.deletedAt),
          isNull(guests.anonymizedAt),
        ),
      )
      .limit(1);
    return row ?? null;
  },

  async create(
    db: DbExecutor,
    input: {
      fullName: string;
      documentType: DocumentType;
      documentNumber: string;
      nationality: string;
      email?: string | null;
      phone?: string | null;
      notes?: string | null;
    },
  ): Promise<typeof guests.$inferSelect> {
    const normalizedDoc = normalizeDocumentNumber(input.documentNumber);
    const documentHash = hashGuestDocument(normalizedDoc);

    const [created] = await db
      .insert(guests)
      .values({
        id: generateUuidV7(),
        fullName: input.fullName.trim(),
        documentType: input.documentType,
        documentNumber: input.documentNumber.trim().toUpperCase(),
        documentHash,
        nationality: input.nationality.trim().toUpperCase(),
        email: input.email && input.email.length > 0 ? input.email.trim().toLowerCase() : null,
        phone: input.phone && input.phone.length > 0 ? input.phone.trim() : null,
        notes: input.notes && input.notes.length > 0 ? input.notes.trim() : null,
      })
      .returning();

    if (!created) {
      throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'No se pudo registrar el huésped.');
    }
    return created;
  },

  async update(
    db: DbExecutor,
    id: string,
    input: {
      fullName?: string;
      documentType?: DocumentType;
      documentNumber?: string;
      nationality?: string;
      email?: string | null;
      phone?: string | null;
      notes?: string | null;
    },
  ): Promise<typeof guests.$inferSelect> {
    const docUpdates =
      input.documentNumber !== undefined
        ? {
            documentNumber: input.documentNumber.trim().toUpperCase(),
            documentHash: hashGuestDocument(input.documentNumber),
          }
        : {};

    const [updated] = await db
      .update(guests)
      .set({
        ...(input.fullName !== undefined ? { fullName: input.fullName.trim() } : {}),
        ...(input.documentType !== undefined ? { documentType: input.documentType } : {}),
        ...docUpdates,
        ...(input.nationality !== undefined
          ? { nationality: input.nationality.trim().toUpperCase() }
          : {}),
        ...(input.email !== undefined
          ? {
              email:
                input.email && input.email.length > 0 ? input.email.trim().toLowerCase() : null,
            }
          : {}),
        ...(input.phone !== undefined
          ? { phone: input.phone && input.phone.length > 0 ? input.phone.trim() : null }
          : {}),
        ...(input.notes !== undefined
          ? { notes: input.notes && input.notes.length > 0 ? input.notes.trim() : null }
          : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(guests.id, id), isNull(guests.deletedAt)))
      .returning();

    if (!updated) {
      throw new AppError(ERROR_CODES.NOT_FOUND, 'Huésped no encontrado.');
    }
    return updated;
  },

  async softDelete(db: DbExecutor, id: string): Promise<void> {
    const now = new Date();
    await db
      .update(guests)
      .set({
        deletedAt: now,
        updatedAt: now,
      })
      .where(and(eq(guests.id, id), isNull(guests.deletedAt)));
  },

  async anonymize(db: DbExecutor, id: string): Promise<typeof guests.$inferSelect> {
    const now = new Date();
    const anonHash = createHash('sha256').update(`${id}:${now.toISOString()}`).digest('hex');
    const shortTag = anonHash.slice(0, 8).toUpperCase();

    const [updated] = await db
      .update(guests)
      .set({
        fullName: `Huésped Anonimizado ${shortTag}`,
        documentType: 'OTHER',
        documentNumber: `ANON-${shortTag}`,
        documentHash: anonHash,
        email: null,
        phone: null,
        notes: null,
        anonymizedAt: now,
        updatedAt: now,
      })
      .where(and(eq(guests.id, id), isNull(guests.deletedAt), isNull(guests.anonymizedAt)))
      .returning();

    if (!updated) {
      throw new AppError(
        ERROR_CODES.CONFLICT,
        'El huésped no existe o ya fue anonimizado previamente.',
      );
    }
    return updated;
  },
};
