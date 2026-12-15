import { contributionPhotoUrl } from "./api";

export function ProposalPhotoStack({ id, slots }: { id: string; slots?: number[] }) {
  return <PhotoStack sources={slots?.map(slot => contributionPhotoUrl(id, slot))} />;
}

export function PhotoStack({ sources }: { sources?: string[] }) {
  if (!sources?.length) return null;
  return <span className="relative isolate block h-9 w-12 shrink-0" aria-hidden="true">
    {sources.slice(0, 3).map((source, index) => (
      <img key={index} src={source} loading="lazy" alt=""
        className={["absolute left-1 top-1 z-20", "absolute left-0 top-1 z-10 -rotate-12", "absolute left-2 top-1 rotate-12"][index] +
          " size-8 rounded-[5px] border border-background bg-muted object-cover shadow-sm"} />
    ))}
  </span>;
}
