"use client";

import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import type { Map as LeafletMap } from "leaflet";
import "leaflet/dist/leaflet.css";
import styles from "./branchMap.module.scss";

interface IProps {
  title: string;
  latitude: number;
  longitude: number;
}

const TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
const ZOOM = 15;

export default function BranchMap({ title, latitude, longitude }: IProps) {
  const t = useTranslations("branchesMap");
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    let map: LeafletMap | undefined;
    let cancelled = false;

    if (!container) {
      return;
    }

    const init = () =>
      import("leaflet").then((L) => {
        if (cancelled) {
          return;
        }

        map = L.map(container, {
          center: [latitude, longitude],
          zoom: ZOOM,
          zoomControl: false,
          dragging: false,
          scrollWheelZoom: false,
          doubleClickZoom: false,
          touchZoom: false,
          boxZoom: false,
          keyboard: false,
        });

        L.tileLayer(TILE_URL, { maxZoom: 19, attribution: ATTRIBUTION }).addTo(map);

        L.marker([latitude, longitude], {
          interactive: false,
          icon: L.divIcon({
            className: styles.marker,
            html: `<span class="${styles.marker_pin}"></span>`,
            iconSize: [32, 42],
            iconAnchor: [16, 42],
          }),
        }).addTo(map);

        map.panBy([0, -16], { animate: false });
      });

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          observer.disconnect();
          init();
        }
      },
      { rootMargin: "200px" }
    );

    observer.observe(container);

    return () => {
      cancelled = true;
      observer.disconnect();
      map?.remove();
    };
  }, [latitude, longitude]);

  const links = [
    {
      name: "Google",
      app: "Google Maps",
      href: `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}`,
    },
    {
      name: "Yandex",
      app: "Yandex Maps",
      href: `https://yandex.com/maps/?rtext=~${latitude},${longitude}&rtt=auto`,
    },
  ];

  return (
    <div className={styles.container}>
      <div className={styles.wrapper}>
        <div ref={containerRef} className={styles.map} />
        <div className={styles.links}>
          {links.map(({ name, app, href }) => (
            <a
              key={name}
              className={styles.link}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              title={t("openIn", { app })}
              aria-label={`${t("openIn", { app })}: ${title}`}
            >
              {name}
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}
