import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  Map as GoogleMap,
  AdvancedMarker,
  Pin,
  InfoWindow,
  useMap,
} from '@vis.gl/react-google-maps';
import { ExternalLink, MapPin, Bookmark, Compass } from 'lucide-react';
import { formatDistanceKm } from '../lib/geo';
import { sanitizeUrl } from '../lib/workspaceService';

export interface HackathonMapPin {
  id: string;
  name: string;
  organizer?: string;
  category: string;
  mode: 'Online' | 'Offline' | 'Hybrid';
  locationLabel: string;
  eventDates?: string;
  deadline?: string;
  website?: string;
  source?: string;
  lat: number;
  lng: number;
  distanceKm: number | null;
  tracked?: boolean;
}

interface HackathonMapProps {
  pins: HackathonMapPin[];
  userLocation: { lat: number; lng: number; label: string } | null;
  canEdit: boolean;
  onSelectPinAction?: (pinId: string) => void;
  actionLabel?: (pin: HackathonMapPin) => string;
}

const MapCameraController: React.FC<{
  userLocation: { lat: number; lng: number; label: string } | null;
}> = ({ userLocation }) => {
  const map = useMap();
  const lastLocKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!map || !userLocation) return;
    const key = `${userLocation.lat.toFixed(4)},${userLocation.lng.toFixed(4)}`;
    if (lastLocKeyRef.current === key) return;
    lastLocKeyRef.current = key;
    map.panTo({ lat: userLocation.lat, lng: userLocation.lng });
    map.setZoom(6);
  }, [map, userLocation]);

  return null;
};

export const HackathonMap: React.FC<HackathonMapProps> = ({
  pins,
  userLocation,
  canEdit,
  onSelectPinAction,
  actionLabel,
}) => {
  const apiKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  const [activePinId, setActivePinId] = useState<string | null>(null);

  const activePin = useMemo(
    () => pins.find((p) => p.id === activePinId) ?? null,
    [pins, activePinId]
  );

  const mountViewRef = useRef<{ center: { lat: number; lng: number }; zoom: number } | null>(null);
  if (!mountViewRef.current) {
    const center = userLocation
      ? { lat: userLocation.lat, lng: userLocation.lng }
      : pins.length > 0
        ? { lat: pins[0].lat, lng: pins[0].lng }
        : { lat: 20.5937, lng: 78.9629 };
    const zoom = userLocation ? 6 : pins.length === 1 ? 8 : 2;
    mountViewRef.current = { center, zoom };
  }

  if (!apiKey) {
    return (
      <div className="rounded-lg border border-neutral-200 dark:border-[#222633] bg-white dark:bg-[#12151C] p-6 text-center space-y-2">
        <MapPin className="w-6 h-6 text-neutral-400 mx-auto" />
        <div className="text-sm font-medium text-neutral-900 dark:text-white">
          Google Maps API key not configured
        </div>
        <p className="text-xs text-neutral-500 max-w-md mx-auto">
          Add <code className="font-mono">VITE_GOOGLE_MAPS_API_KEY</code> to your environment settings to display the interactive worldwide hackathon map.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-neutral-200 dark:border-[#222633] bg-white dark:bg-[#12151C] overflow-hidden">
      <div className="px-4 py-2.5 border-b border-neutral-200 dark:border-[#222633] flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 text-neutral-700 dark:text-neutral-200 font-medium">
          <Compass className="w-3.5 h-3.5 text-[#22D3EE]" />
          <span>Interactive Worldwide Hackathon Map</span>
          <span className="font-mono text-[11px] text-neutral-500">
            · {pins.length} mapped {pins.length === 1 ? 'location' : 'locations'}
          </span>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-neutral-500">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-indigo-500 inline-block" /> Hackathon Pin
          </span>
          {userLocation && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-cyan-400 inline-block" /> Your Location
            </span>
          )}
        </div>
      </div>

      <div className="w-full h-[500px] relative">
        <APIProvider apiKey={apiKey} language="en">
          <GoogleMap
            defaultCenter={mountViewRef.current.center}
            defaultZoom={mountViewRef.current.zoom}
            mapId="DEMO_MAP_ID"
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            gestureHandling="greedy"
            className="w-full h-full"
          >
            <MapCameraController userLocation={userLocation} />
            {userLocation && (
              <AdvancedMarker
                position={{ lat: userLocation.lat, lng: userLocation.lng }}
                title={`Origin: ${userLocation.label}`}
                zIndex={1000}
              >
                <Pin background="#06B6D4" borderColor="#0E7490" glyphColor="#FFFFFF" />
              </AdvancedMarker>
            )}

            {pins.map((pin) => (
              <AdvancedMarker
                key={pin.id}
                position={{ lat: pin.lat, lng: pin.lng }}
                title={pin.name}
                onClick={() => setActivePinId(pin.id)}
              >
                <Pin
                  background={pin.tracked ? '#10B981' : '#6366F1'}
                  borderColor={pin.tracked ? '#047857' : '#3730A3'}
                  glyphColor="#FFFFFF"
                />
              </AdvancedMarker>
            ))}

            {activePin && (
              <InfoWindow
                position={{ lat: activePin.lat, lng: activePin.lng }}
                onCloseClick={() => setActivePinId(null)}
              >
                <div className="max-w-[260px] text-neutral-900 space-y-2 p-1">
                  <div>
                    <div className="text-[11px] font-mono uppercase text-indigo-600 font-semibold">
                      {activePin.category} · {activePin.mode}
                    </div>
                    <h3 className="text-sm font-semibold text-neutral-900 leading-snug mt-0.5">
                      {activePin.name}
                    </h3>
                    {activePin.organizer && (
                      <div className="text-xs text-neutral-600 mt-0.5">{activePin.organizer}</div>
                    )}
                  </div>

                  <div className="text-xs text-neutral-700 space-y-0.5">
                    <div className="flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-indigo-600 shrink-0" />
                      <span>{activePin.locationLabel}</span>
                    </div>
                    {activePin.distanceKm !== null && (
                      <div className="text-[11px] font-mono text-cyan-700 font-medium">
                        {formatDistanceKm(activePin.distanceKm)} from your origin
                      </div>
                    )}
                    {(activePin.eventDates || activePin.deadline) && (
                      <div className="text-[11px] text-neutral-500">
                        {activePin.eventDates || `Deadline: ${activePin.deadline}`}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 pt-1.5 border-t border-neutral-200">
                    {activePin.website && sanitizeUrl(activePin.website) && (
                      <a
                        href={sanitizeUrl(activePin.website)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline"
                      >
                        Official Site <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    {onSelectPinAction && canEdit && (
                      <button
                        type="button"
                        onClick={() => onSelectPinAction(activePin.id)}
                        className="ml-auto inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
                      >
                        <Bookmark className="w-3 h-3" />
                        {actionLabel ? actionLabel(activePin) : 'Track'}
                      </button>
                    )}
                  </div>
                </div>
              </InfoWindow>
            )}
          </GoogleMap>
        </APIProvider>
      </div>
    </div>
  );
};
