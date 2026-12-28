import { useEffect, useRef, useState } from "react";
import type { Map as LeafletMap, Marker } from "leaflet";
import { text, type Locale } from "@/lib/i18n";
import type { Position } from "@/lib/poi-details";

export function PoiMap({ locale, point, onPick }: {
  locale: Locale; point?: Position; onPick: (latitude:number,longitude:number)=>void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [map,setMap] = useState<LeafletMap>();
  const [error,setError] = useState(false);
  const initial = useRef(point);
  const pick = useRef(onPick);
  useEffect(() => { pick.current = onPick; },[onPick]);

  useEffect(() => {
    let disposed = false;
    let instance: LeafletMap | undefined;
    let resize: ResizeObserver | undefined;
    import("leaflet").then(L => {
      if (disposed || !container.current) return;
      const start = initial.current;
      instance = L.map(container.current,{scrollWheelZoom:false,attributionControl:false})
        .setView(start ? [start.latitude,start.longitude] : [-4.269444,15.271111],start?17:12);
      L.control.attribution({prefix:false}).addTo(instance);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{
        maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
      }).on("tileerror",()=>{ if (!disposed) setError(true); }).addTo(instance);
      instance.on("click",event => {
        const {lat,lng} = event.latlng.wrap();
        pick.current(lat,lng);
      });
      resize = new ResizeObserver(()=>instance?.invalidateSize());
      resize.observe(container.current);
      setMap(instance);
    }).catch(()=>{ if (!disposed) setError(true); });
    return () => { disposed = true; resize?.disconnect(); instance?.remove(); };
  },[]);

  const latitude=point?.latitude, longitude=point?.longitude;
  useEffect(() => {
    if (!map || latitude===undefined || longitude===undefined) return;
    let disposed = false;
    let marker: Marker | undefined;
    import("leaflet").then(L => {
      if (disposed) return;
      const coords = L.latLng(latitude,longitude);
      if (!map.getBounds().contains(coords)) map.panTo(coords,{animate:false});
      const icon = L.divIcon({className:"",iconSize:[28,36],iconAnchor:[14,36],
        html:'<svg viewBox="0 0 28 36" width="28" height="36"><path fill="#b91c1c" stroke="white" stroke-width="2" d="M14 35Q1 21 1 14a13 13 0 1 1 26 0Q27 21 14 35Z"/><circle fill="white" cx="14" cy="14" r="5"/></svg>'});
      marker = L.marker(coords,{icon,draggable:true,title:text(locale,"Position du lieu","Place position")})
        .addTo(map).on("dragend",()=>{
          const moved = marker!.getLatLng().wrap();
          pick.current(moved.lat,moved.lng);
        });
    });
    return () => { disposed=true; marker?.remove(); };
  },[map,latitude,longitude,locale]);
  return <>
    <p className="text-xs text-muted-foreground">{text(locale,
      "Cliquez sur la carte ou déplacez le repère. La vue initiale ne sélectionne aucun point.",
      "Click the map or drag the pin. The initial view does not select a point.")}</p>
    <div ref={container} className="relative isolate z-0 h-64 w-full overflow-hidden rounded-md border border-border"
      role="region" aria-label={text(locale,"Carte interactive","Interactive map")} />
    {error && <p role="status" className="text-sm">{text(locale,"Fond de carte indisponible. Saisissez les coordonnées ci-dessus.",
      "Map tiles unavailable. Enter the coordinates above.")}</p>}
  </>;
}
