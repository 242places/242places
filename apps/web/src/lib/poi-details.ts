export type Position = {latitude:number; longitude:number; role:"centre"|"entrance"};
export type PoiDetails = {address?:string; secondaryCategories?:string[]; location?:Position};
export type PointFields = {
  address:string; secondaryCategories:string[]; latitude:string; longitude:string; role:Position["role"];
};

export function pointFields(record?: PoiDetails): PointFields {
  return {
    address:record?.address ?? "", secondaryCategories:record?.secondaryCategories ?? [],
    latitude:record?.location?.latitude.toString() ?? "", longitude:record?.location?.longitude.toString() ?? "",
    role:record?.location?.role ?? "centre",
  };
}

function coordinate(value:string, limit:number) {
  const trimmed = value.trim().replace(",",".");
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(trimmed)) return;
  const number = Number(trimmed);
  return Math.abs(number)<=limit ? number : undefined;
}

export function poiDetails(fields:PointFields): PoiDetails | undefined {
  const details:PoiDetails = {};
  if (fields.address.trim()) details.address = fields.address.trim();
  if (fields.secondaryCategories.length) details.secondaryCategories = fields.secondaryCategories;
  if (!fields.latitude.trim() && !fields.longitude.trim()) return details;
  const latitude = coordinate(fields.latitude,90);
  const longitude = coordinate(fields.longitude,180);
  if (latitude===undefined || longitude===undefined) return;
  return {...details,location:{latitude,longitude,role:fields.role}};
}
