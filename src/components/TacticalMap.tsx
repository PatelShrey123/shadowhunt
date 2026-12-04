import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import { ActivePing, Coordinates, PlayerPublic, ZoneConfig } from '../../shared/types';
import { CompassTarget } from './HunterCompass';

export type MapStyle = 'dark' | 'satellite' | 'street';

interface TacticalMapProps {
  zone: ZoneConfig;
  players: PlayerPublic[];
  activePings: ActivePing[];
  lastKnownPing?: CompassTarget | null;
  extractionPoint?: Coordinates | null;
  extractionRadiusMeters?: number;
  youId: string;
  mapStyle?: MapStyle;
  followCoords?: Coordinates | null;
  panTrigger?: { coords: Coordinates; seq: number } | null;
  onUserDrag?: () => void;
  interactiveCenterPick?: boolean;
  onPickCenter?: (coords: Coordinates) => void;
  simClickMove?: boolean;
  onSimMove?: (coords: Coordinates) => void;
  className?: string;
}

export const TacticalMap: React.FC<TacticalMapProps> = ({
  zone,
  players,
  activePings,
  lastKnownPing = null,
  extractionPoint = null,
  extractionRadiusMeters = 35,
  youId,
  mapStyle = 'satellite',
  followCoords = null,
  panTrigger = null,
  onUserDrag,
  interactiveCenterPick = false,
  onPickCenter,
  simClickMove = false,
  onSimMove,
  className = 'h-full w-full',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const lastCenterRef = useRef<string>('');
  const lastFollowRef = useRef<string>('');

  const onPickCenterRef = useRef(onPickCenter);
  onPickCenterRef.current = onPickCenter;
  const onSimMoveRef = useRef(onSimMove);
  onSimMoveRef.current = onSimMove;
  const onUserDragRef = useRef(onUserDrag);
  onUserDragRef.current = onUserDrag;
  const interactivePickRef = useRef(interactiveCenterPick);
  interactivePickRef.current = interactiveCenterPick;
  const simClickMoveRef = useRef(simClickMove);
  simClickMoveRef.current = simClickMove;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [zone.center.lat, zone.center.lng],
      zoom: 16,
      zoomControl: false,
    });

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    const tileGroup = L.layerGroup().addTo(map);
    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    tileLayerGroupRef.current = tileGroup;
    layerGroupRef.current = group;

    map.on('dragstart', () => {
      onUserDragRef.current?.();
    });

    map.on('click', (e: L.LeafletMouseEvent) => {
      const coords = { lat: e.latlng.lat, lng: e.latlng.lng };
      if (interactivePickRef.current && onPickCenterRef.current) {
        onPickCenterRef.current(coords);
      } else if (simClickMoveRef.current && onSimMoveRef.current) {
        onSimMoveRef.current(coords);
      }
    });

    return () => {
      map.remove();
      mapRef.current = null;
      tileLayerGroupRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  // Swap tile layers cleanly when mapStyle changes
  useEffect(() => {
    const tileGroup = tileLayerGroupRef.current;
    if (!tileGroup) return;
    tileGroup.clearLayers();

    if (mapStyle === 'satellite') {
      L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        {
          attribution: '&copy; Esri, Maxar, Earthstar Geographics',
          maxNativeZoom: 18,
          maxZoom: 19,
        },
      ).addTo(tileGroup);
      L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
        {
          maxNativeZoom: 18,
          maxZoom: 19,
        },
      ).addTo(tileGroup);
    } else {
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19,
      }).addTo(tileGroup);
    }
  }, [mapStyle]);

  // Re-center map when zone center changes (if not actively following player)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || followCoords) return;
    const key = `${zone.center.lat.toFixed(5)},${zone.center.lng.toFixed(5)}`;
    if (lastCenterRef.current !== key) {
      lastCenterRef.current = key;
      map.panTo([zone.center.lat, zone.center.lng], { animate: true });
    }
  }, [zone.center.lat, zone.center.lng, followCoords]);

  // Follow user GPS dot when Follow Mode is active
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !followCoords) return;
    const key = `${followCoords.lat.toFixed(5)},${followCoords.lng.toFixed(5)}`;
    if (lastFollowRef.current !== key) {
      lastFollowRef.current = key;
      map.panTo([followCoords.lat, followCoords.lng], { animate: true });
    }
  }, [followCoords]);

  // Explicit one-shot pan trigger (e.g. "Zone" button or tapping Hunter Compass)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !panTrigger) return;
    map.panTo([panTrigger.coords.lat, panTrigger.coords.lng], { animate: true });
  }, [panTrigger]);

  useEffect(() => {
    const group = layerGroupRef.current;
    if (!group) return;
    group.clearLayers();

    // Safe zone ring (ShadowHunt exact violet #7C4DFF, 0.12 fill)
    L.circle([zone.center.lat, zone.center.lng], {
      radius: zone.currentRadiusMeters,
      color: '#7C4DFF',
      weight: 2.5,
      opacity: 0.95,
      fillColor: '#7C4DFF',
      fillOpacity: 0.12,
    }).addTo(group);

    // Next shrink preview ring (lavender dashed #B39DFF, 0.5 opacity)
    if (zone.nextRadiusMeters < zone.currentRadiusMeters) {
      L.circle([zone.center.lat, zone.center.lng], {
        radius: zone.nextRadiusMeters,
        color: '#B39DFF',
        weight: 1.5,
        dashArray: '4 6',
        opacity: 0.5,
        fillOpacity: 0,
      }).addTo(group);
    }

    // Extraction point ring & chamfered marker
    if (extractionPoint) {
      L.circle([extractionPoint.lat, extractionPoint.lng], {
        radius: extractionRadiusMeters,
        color: '#FFFFFF',
        weight: 2,
        dashArray: '4 4',
        fillColor: '#E9E2FF',
        fillOpacity: 0.16,
      }).addTo(group);

      const evacIcon = L.divIcon({
        className: 'shadowhunt-evac-icon',
        html: `
          <div style="width:16px;height:16px;background:#FFFFFF;border:2px solid #4A26C9;clip-path:polygon(4px 0,100% 0,100% calc(100% - 4px),calc(100% - 4px) 100%,0 100%,0 4px);box-shadow:0 0 14px rgba(255,255,255,0.7);"></div>
        `,
        iconSize: [16, 16],
        iconAnchor: [8, 8],
      });
      L.marker([extractionPoint.lat, extractionPoint.lng], { icon: evacIcon })
        .bindTooltip(`EVAC (${extractionRadiusMeters}m)`, {
          permanent: true,
          direction: 'top',
          offset: [0, -10],
        })
        .addTo(group);
    }

    // Center crosshair in lobby pick mode
    if (interactiveCenterPick) {
      L.circleMarker([zone.center.lat, zone.center.lng], {
        radius: 5,
        color: '#FFFFFF',
        fillColor: '#7C4DFF',
        fillOpacity: 1,
        weight: 2,
      })
        .bindTooltip('Arena Center', { direction: 'top', offset: [0, -6] })
        .addTo(group);
    }

    // Last known ping ghost marker (when no live ping active)
    if (activePings.length === 0 && lastKnownPing && !lastKnownPing.isLive) {
      const ghostIcon = L.divIcon({
        className: 'shadowhunt-ghost-ping',
        html: `
          <div style="width:14px;height:14px;border-radius:9999px;border:2px dashed #B39DFF;background:rgba(124,77,255,0.22);"></div>
        `,
        iconSize: [14, 14],
        iconAnchor: [7, 7],
      });
      L.marker([lastKnownPing.coords.lat, lastKnownPing.coords.lng], { icon: ghostIcon })
        .bindTooltip(`LAST: ${lastKnownPing.label}`, { direction: 'top', offset: [0, -8] })
        .addTo(group);
    }

    // Active GPS Pings (ShadowHunt violet-white radar pulse)
    for (const ping of activePings) {
      const pingIcon = L.divIcon({
        className: 'shadowhunt-ping-icon',
        html: `
          <div style="position:relative;width:36px;height:36px;display:flex;align-items:center;justify-content:center;">
            <div class="ping-pulse-ring" style="position:absolute;inset:0;border-radius:9999px;border:2px solid #B39DFF;background:rgba(124,77,255,0.28);"></div>
            <div style="width:12px;height:12px;border-radius:9999px;background:#FFFFFF;border:3px solid #7C4DFF;box-shadow:0 0 14px #7C4DFF;"></div>
          </div>
        `,
        iconSize: [36, 36],
        iconAnchor: [18, 18],
      });

      L.marker([ping.coords.lat, ping.coords.lng], { icon: pingIcon })
        .bindTooltip(`PING: ${ping.playerName}`, {
          permanent: true,
          direction: 'top',
          offset: [0, -14],
        })
        .addTo(group);
    }

    // Dashed white bearing line from Hunter to target ping (matching shadowhunt.fun SVG)
    const youPlayer = players.find((p) => p.id === youId);
    if (youPlayer?.team === 'hunter' && youPlayer.coords && lastKnownPing) {
      L.polyline(
        [
          [youPlayer.coords.lat, youPlayer.coords.lng],
          [lastKnownPing.coords.lat, lastKnownPing.coords.lng],
        ],
        {
          color: '#FFFFFF',
          weight: 1.5,
          opacity: 0.45,
          dashArray: '3 5',
        },
      ).addTo(group);
    }

    // Visible players:
    // Hunter (you/teammates) = white circle halo + crisp white dot with #7C4DFF border (shadowhunt.fun style)
    // Shadow = violet circle with white ring
    for (const p of players) {
      if (!p.coords) continue;
      const isYou = p.id === youId;

      let html = '';
      if (!p.isAlive && !p.extractedAt) {
        html = `<div style="width:12px;height:12px;border-radius:9999px;background:#3D3560;border:2px solid #BDB3E6;opacity:0.5;"></div>`;
      } else if (p.team === 'hunter') {
        html = `
          <div style="position:relative;width:24px;height:24px;display:flex;align-items:center;justify-content:center;">
            <div style="position:absolute;inset:0;border-radius:9999px;background:rgba(255,255,255,${
              isYou ? '0.2' : '0.12'
            });"></div>
            <div style="width:${isYou ? 13 : 10}px;height:${
              isYou ? 13 : 10
            }px;border-radius:9999px;background:#FFFFFF;border:2.5px solid #7C4DFF;box-shadow:0 0 10px rgba(124,77,255,0.65);"></div>
          </div>
        `;
      } else {
        const size = isYou ? 16 : 13;
        html = `
          <div style="width:${size}px;height:${size}px;border-radius:9999px;background:${
            p.extractedAt ? '#E9E2FF' : '#7C4DFF'
          };border:2px solid #FFFFFF;box-shadow:0 0 10px rgba(124,77,255,0.9);"></div>
        `;
      }

      const icon = L.divIcon({
        className: 'shadowhunt-player-icon',
        html,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });

      L.marker([p.coords.lat, p.coords.lng], { icon })
        .bindTooltip(
          `${p.name}${isYou ? ' (You)' : ''}${
            p.extractedAt ? ' [Evac]' : !p.isAlive ? ' [Tagged]' : ''
          }`,
          { direction: 'top', offset: [0, -8] },
        )
        .addTo(group);
    }
  }, [
    zone,
    players,
    activePings,
    lastKnownPing,
    extractionPoint,
    extractionRadiusMeters,
    youId,
    interactiveCenterPick,
  ]);

  const styleClass =
    mapStyle === 'satellite'
      ? 'map-style-satellite'
      : mapStyle === 'street'
        ? 'map-style-street'
        : 'map-style-dark';

  return (
    <div
      className={`${className} ${styleClass} ${
        interactiveCenterPick || simClickMove ? 'cursor-crosshair' : ''
      }`}
    >
      {/* Keep a dedicated empty node for Leaflet so React className updates never strip .leaflet-container */}
      <div ref={containerRef} className="h-full w-full" />
    </div>
  );
};
