"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Hospital,
  Hotel,
  Mail,
  MapPin,
  MapPinOff,
  Plus,
  Store,
  Utensils,
  type LucideIcon,
} from "lucide-react";
import type { PublishedPoi } from "@/lib/poi-preview";
import type { PlacePhoto } from "@/lib/place-photo";
import { text, type Locale } from "@/lib/i18n";
import type { Category } from "./poi-category";
import { Button } from "./ui/button";

const icons: Record<string, LucideIcon> = {
  market: Store,
  restaurant: Utensils,
  hotel: Hotel,
  clinic: Hospital,
  hospital: Hospital,
  "post-office": Mail,
};

function Cover({
  category,
  photo,
  locale,
}: {
  category: string;
  photo?: PlacePhoto;
  locale: Locale;
}) {
  const [failed, setFailed] = useState(false);
  const Icon = icons[category] ?? MapPin;
  if (!photo || failed)
    return (
      <div className="point-placeholder" data-category={category}>
        <Icon aria-hidden size={38} strokeWidth={1.4} />
      </div>
    );
  return (
    <img
      src={photo.src}
      srcSet={photo.srcSet}
      sizes="280px"
      loading="lazy"
      alt={photo.caption[locale]}
      width={photo.width}
      height={photo.height}
      onError={() => setFailed(true)}
    />
  );
}

export function PoiList({
  locale,
  items,
  parent,
  name,
  photos = {},
  categories = [],
  canAdd = true,
}: {
  locale: Locale;
  items: (PublishedPoi & { locality: string })[];
  categories?: Category[];
  photos?: Record<string, PlacePhoto[]>;
  parent: string;
  name: string;
  canAdd?: boolean;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  useEffect(() => {
    const row = track.current;
    if (!row) return;
    const measure = () =>
      setEdges({
        left: row.scrollLeft > 1,
        right: row.scrollLeft + row.clientWidth < row.scrollWidth - 1,
      });
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(row);
    row.addEventListener("scroll", measure, { passive: true });
    return () => {
      row.removeEventListener("scroll", measure);
      observer?.disconnect();
    };
  }, [items]);
  function move(direction: number) {
    const row = track.current;
    if (row) row.scrollBy({ left: direction * row.clientWidth * 0.85 });
  }
  return (
    <section className="nearby" aria-labelledby="poi-title">
      <div className="nearby-heading">
        <h2 id="poi-title">{text(locale, `Lieux à ${name}`, `Places in ${name}`)}</h2>
        <div>
          {canAdd && (
            <Button asChild variant="outline" className="rounded-full">
              <Link href={`/${locale}/contribute?type=new-poi&place=${parent}`}>
                <Plus aria-hidden />
                {text(locale, "Ajouter un lieu", "Add a place")}
              </Link>
            </Button>
          )}
          {items.length > 0 && (
            <Link className="all-points" href={`/${locale}/explore?mode=pois&parent=${parent}`}>
              {text(locale, "Voir tout", "View all")} <ArrowRight size={16} aria-hidden />
            </Link>
          )}
        </div>
      </div>
      {items.length === 0 ? (
        <p className="no-points">
          <MapPinOff size={18} aria-hidden />
          {text(locale, "Aucun lieu publié pour le moment.", "No places published yet.")}
        </p>
      ) : (
        <>
          <div ref={track} className="point-track">
            {items.map((item) => (
              <Link key={item.id} href={`/${locale}/pois/${item.id}`} className="place-preview">
                <Cover category={item.category} photo={photos[item.id]?.[0]} locale={locale} />
                <div>
                  <small>
                    {categories.find((c) => c.code === item.category)?.[locale] ?? item.category}
                  </small>
                  <h3>{item.name}</h3>
                  <span>
                    {item.locality}
                    <ArrowRight size={17} aria-hidden />
                  </span>
                </div>
              </Link>
            ))}
          </div>
          {(edges.left || edges.right) && (
            <div className="point-controls">
              <Button
                size="icon"
                variant="outline"
                disabled={!edges.left}
                onClick={() => move(-1)}
                aria-label={text(locale, "Lieux précédents", "Previous places")}
              >
                <ChevronLeft />
              </Button>
              <Button
                size="icon"
                variant="outline"
                disabled={!edges.right}
                onClick={() => move(1)}
                aria-label={text(locale, "Lieux suivants", "Next places")}
              >
                <ChevronRight />
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
