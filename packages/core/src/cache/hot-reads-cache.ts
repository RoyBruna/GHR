import type { GhrDatabase } from '@ghr/db';
import type { ChecklistTemplateDto, HotelSettingsDto, WorkAreaDto } from '@ghr/shared';

export const HOT_CACHE_TTL_MS = 60_000;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

interface HotReadsStore {
  hotelSettings: CacheEntry<HotelSettingsDto> | null;
  workAreas: Map<string, CacheEntry<WorkAreaDto[]>>;
  checklistTemplates: Map<string, CacheEntry<ChecklistTemplateDto[]>>;
}

// Key cache stores by DB instance so isolated test databases never share stale entries.
const storesByDb = new WeakMap<object, HotReadsStore>();

function getStore(db: GhrDatabase): HotReadsStore {
  const key = db as unknown as object;
  let store = storesByDb.get(key);
  if (!store) {
    store = {
      hotelSettings: null,
      workAreas: new Map(),
      checklistTemplates: new Map(),
    };
    storesByDb.set(key, store);
  }
  return store;
}

function isFresh<T>(entry: CacheEntry<T> | null | undefined): entry is CacheEntry<T> {
  return Boolean(entry && entry.expiresAt > Date.now());
}

export function getCachedHotelSettings(db: GhrDatabase): HotelSettingsDto | null {
  const entry = getStore(db).hotelSettings;
  return isFresh(entry) ? entry.value : null;
}

export function setCachedHotelSettings(db: GhrDatabase, value: HotelSettingsDto): void {
  getStore(db).hotelSettings = { value, expiresAt: Date.now() + HOT_CACHE_TTL_MS };
}

export function invalidateHotelSettings(db: GhrDatabase): void {
  getStore(db).hotelSettings = null;
}

export function getCachedWorkAreas(
  db: GhrDatabase,
  includeInactive: boolean,
): WorkAreaDto[] | null {
  const entry = getStore(db).workAreas.get(includeInactive ? 'all' : 'active');
  return isFresh(entry) ? entry.value : null;
}

export function setCachedWorkAreas(
  db: GhrDatabase,
  includeInactive: boolean,
  value: WorkAreaDto[],
): void {
  getStore(db).workAreas.set(includeInactive ? 'all' : 'active', {
    value,
    expiresAt: Date.now() + HOT_CACHE_TTL_MS,
  });
}

export function invalidateWorkAreas(db: GhrDatabase): void {
  getStore(db).workAreas.clear();
}

export function getCachedChecklistTemplates(
  db: GhrDatabase,
  includeInactive: boolean,
): ChecklistTemplateDto[] | null {
  const entry = getStore(db).checklistTemplates.get(includeInactive ? 'all' : 'active');
  return isFresh(entry) ? entry.value : null;
}

export function setCachedChecklistTemplates(
  db: GhrDatabase,
  includeInactive: boolean,
  value: ChecklistTemplateDto[],
): void {
  getStore(db).checklistTemplates.set(includeInactive ? 'all' : 'active', {
    value,
    expiresAt: Date.now() + HOT_CACHE_TTL_MS,
  });
}

export function invalidateChecklistTemplates(db: GhrDatabase): void {
  getStore(db).checklistTemplates.clear();
}

export function clearHotReadsCache(db: GhrDatabase): void {
  const store = getStore(db);
  store.hotelSettings = null;
  store.workAreas.clear();
  store.checklistTemplates.clear();
}
