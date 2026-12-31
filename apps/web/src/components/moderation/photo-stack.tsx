import { contributionPhotoUrl } from "./api";
import { PlaceGallery } from "../place-gallery";
import type { Locale } from "@/lib/i18n";
import type { PhotoThumbnail } from "@/lib/place-photo";

type StackProps = {locale:Locale; name:string};

export function ProposalPhotoStack({ id, slots, ...props }: StackProps & { id: string; slots?: number[] }) {
  return <PhotoStack {...props} photos={slots?.map(slot => ({id:String(slot),src:contributionPhotoUrl(id,slot)}))} />;
}

export function PhotoStack({ photos, locale, name }: StackProps & {photos?: PhotoThumbnail[]}) {
  if (!photos?.length) return null;
  return <PlaceGallery locale={locale} placeName={name}
    photos={photos.map(photo => ({caption:{fr:name,en:name},...photo}))}
    trigger={<span className="relative isolate block h-9 w-12 shrink-0" aria-hidden="true">
    {photos.slice(0, 3).map(({src}, index) => (
      <span key={index}
        className={["absolute left-1 top-1 z-20", "absolute left-0 top-1 z-10 -rotate-12", "absolute left-2 top-1 rotate-12"][index] +
          " staff-photo-stack-frame rounded-[5px] border border-background bg-muted shadow-sm"}>
        <img src={src} loading="lazy" alt="" />
      </span>
    ))}
  </span>} />;
}
