import { publishedPois, RESOURCE_NAMES, type GeographicCatalog } from '242places';

export const types = ['correction', 'new-place', 'new-poi', 'observation', 'duplicate', 'photos'] as const;
type ContributionType = typeof types[number];

export interface ContributionInput {
  type: ContributionType | 'edit-poi' | 'withdraw-poi';
  category?: string;
  address?: string;
  secondaryCategories?: string[];
  location?: {latitude:number; longitude:number; role:'centre'|'entrance'};
  poiId?: string;
  baseRevision?: number;
  title: string;
  description: string;
  source: string;
  permission: true;
  placeId?: string;
  parentId?: string;
  placeKind?: string;
  removedPhotoIds?: string[];
  observationDate?: string;
}

export const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const uuidV4 = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;
const inputFields = new Set(['type', 'title', 'description', 'source', 'permission',
  'placeId', 'parentId', 'category', 'address', 'location', 'secondaryCategories', 'observationDate']);

function fields(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function boundedText(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= max && !trimmed.includes('\0') ? trimmed : undefined;
}

function date(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
}

export function contributionInput(value: unknown, catalog: GeographicCatalog, editorial = false): ContributionInput | undefined {
  const data = fields(value);
  if (!data || Object.keys(data).some(key => !inputFields.has(key)) || data.permission !== true) return;
  const type = types.find(candidate => candidate === data.type);
  if (type === 'photos') {
    if (Object.keys(data).some(key => !['type', 'placeId', 'permission'].includes(key)) ||
        typeof data.placeId !== 'string' || !uuid.test(data.placeId)) return;
    const placeId = data.placeId.toLowerCase();
    const place = RESOURCE_NAMES.map(resource => catalog.find(resource, placeId)).find(Boolean);
    if (!place) return;
    return { type, placeId, title: place.name, description: '', source: '', permission: true };
  }
  const title = boundedText(data.title, 160);
  const staffPoi = editorial && type === 'new-poi';
  const empty = (value:unknown) => value === undefined || (typeof value === 'string' && !value.trim());
  const description = staffPoi && empty(data.description) ? '' : boundedText(data.description, 2000);
  const source = staffPoi && empty(data.source) ? 'staff-entry:no-external-source' : boundedText(data.source, 500);
  if (!type || !title || description === undefined || !source) return;
  if (data.observationDate !== undefined && !date(data.observationDate)) return;

  const existingPlace = (id: unknown): id is string => typeof id === 'string' && uuid.test(id) &&
    ((editorial && type === 'correction') || RESOURCE_NAMES.some(resource => catalog.find(resource, id.toLowerCase()) !== undefined));
  if (data.placeId !== undefined && !existingPlace(data.placeId)) return;
  if (data.parentId !== undefined && !existingPlace(data.parentId)) return;
  const placeId = typeof data.placeId === 'string' ? data.placeId.toLowerCase() : undefined;
  const parentId = typeof data.parentId === 'string' ? data.parentId.toLowerCase() : undefined;
  if (placeId && parentId) return;
  const category = data.category;
  const details: Pick<ContributionInput,'address'|'location'|'secondaryCategories'> = {};
  if (type !== 'new-poi' && [data.address,data.location,data.secondaryCategories].some(value => value !== undefined)) return;
  if (data.address !== undefined) {
    const address = boundedText(data.address,300);
    if (!address) return;
    details.address = address;
  }
  if (data.location !== undefined) {
    const point = fields(data.location);
    if (!point || Object.keys(point).length !== 3) return;
    const {latitude,longitude,role} = point;
    if (typeof latitude !== 'number' || !Number.isFinite(latitude) || Math.abs(latitude)>90 ||
        typeof longitude !== 'number' || !Number.isFinite(longitude) || Math.abs(longitude)>180 ||
        (role !== 'entrance' && role !== 'centre')) return;
    details.location = { latitude,longitude,role };
  }
  const validCode = (value: unknown) => typeof value === 'string' && value.length<=64 &&
    /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(value) &&
    (editorial || publishedPois(catalog).categories.some(item => item.code === value));
  const extra = data.secondaryCategories;
  if (extra !== undefined) {
    if (!Array.isArray(extra) || extra.length>10 || new Set(extra).size!==extra.length ||
        extra.includes(category) || !extra.every(validCode)) return;
    if (extra.length) details.secondaryCategories = [...extra].sort();
  }
  if (type === 'new-poi') {
    if (!parentId || catalog.find('countries', parentId) || catalog.find('departments', parentId)
      || !validCode(category)) return;
  } else if (category !== undefined) return;
  if (type === 'new-place' || type === 'new-poi' ? !parentId : type === 'observation' ? !placeId && !parentId : !placeId) return;

  return { type, title, description, source, permission: true, ...details,
    ...(typeof category === 'string' ? { category } : {}),
    ...(placeId ? { placeId } : {}),
    ...(parentId ? { parentId } : {}),
    ...(date(data.observationDate) ? { observationDate: data.observationDate } : {}),
  };
}

export function idempotencyKey(input: unknown): string | undefined {
  return typeof input === 'string' && uuidV4.test(input) ? input.toLowerCase() : undefined;
}

export function statusInput(input: unknown): { id: string; trackingToken: string } | undefined {
  const data = fields(input);
  if (!data || Object.keys(data).length !== 2 || typeof data.id !== 'string' || !uuid.test(data.id)
    || typeof data.trackingToken !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(data.trackingToken)) return;
  return { id: data.id.toLowerCase(), trackingToken: data.trackingToken };
}
