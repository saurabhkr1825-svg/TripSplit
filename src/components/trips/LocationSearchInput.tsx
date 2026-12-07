import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Loader2, MapPin, Search, X } from 'lucide-react';
import { GeocodeResult, searchPlaces } from '../../utils/geo';

interface LocationSearchInputProps {
  onSelectPlace: (place: GeocodeResult) => void;
  placeholder?: string;
  initialQuery?: string;
}

export const LocationSearchInput: React.FC<LocationSearchInputProps> = ({
  onSelectPlace,
  placeholder = 'Search place, landmark, or city (OpenStreetMap)…',
  initialQuery = '',
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setQuery(initialQuery);
    setResults([]);
    setError(null);
    setHasSearched(false);
    setOpen(false);
  }, [initialQuery]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const runSearch = async (searchText: string) => {
    const trimmed = searchText.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setError(null);
      setHasSearched(false);
      setLoading(false);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError(null);
    setOpen(true);

    const res = await searchPlaces(trimmed, { signal: controller.signal });
    if (controller.signal.aborted) return;

    setLoading(false);
    setHasSearched(true);
    setResults(res.results);
    setError(res.error ?? null);
  };

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      abortRef.current?.abort();
      setResults([]);
      setError(null);
      setHasSearched(false);
      setLoading(false);
      return;
    }

    const timer = setTimeout(() => {
      void runSearch(trimmed);
    }, 450);

    return () => {
      clearTimeout(timer);
    };
  }, [query]);

  return (
    <div className="relative" ref={containerRef}>
      <label
        htmlFor="stop-location-search"
        className="block text-xs font-semibold text-[#334155] mb-1.5"
      >
        Search Location (OpenStreetMap)
      </label>
      <div className="relative">
        <Search className="h-4 w-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          id="stop-location-search"
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            if (e.target.value.trim().length >= 2) {
              setOpen(true);
            }
          }}
          onFocus={() => {
            if (results.length > 0 || error || hasSearched) setOpen(true);
          }}
          placeholder={placeholder}
          autoComplete="off"
          className="w-full h-10 pl-9 pr-9 rounded-xl border border-[#E2E8F0] text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
        />
        {loading ? (
          <Loader2
            aria-label="Searching places"
            className="h-4 w-4 text-[#3B5BDB] animate-spin absolute right-3 top-1/2 -translate-y-1/2"
          />
        ) : (
          query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setResults([]);
                setError(null);
                setHasSearched(false);
                setOpen(false);
              }}
              aria-label="Clear location search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-[#94A3B8] hover:text-[#475569] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )
        )}
      </div>

      {open && (loading || error || hasSearched) && (
        <div
          role="listbox"
          aria-label="Location search results"
          className="absolute left-0 right-0 mt-1.5 max-h-60 overflow-y-auto rounded-xl border border-[#E2E8F0] bg-white shadow-[0_12px_28px_rgba(15,23,42,0.14)] z-40"
        >
          {loading && (
            <div className="px-3.5 py-3 flex items-center gap-2 text-xs text-[#64748B]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#3B5BDB]" />
              Searching OpenStreetMap places…
            </div>
          )}

          {!loading && error && (
            <div className="px-3.5 py-3 space-y-2">
              <div className="flex items-start gap-2 text-xs text-[#E11D48]">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
              <button
                type="button"
                onClick={() => void runSearch(query)}
                className="text-xs font-semibold text-[#3B5BDB] hover:underline cursor-pointer"
              >
                Retry search
              </button>
            </div>
          )}

          {!loading && !error && hasSearched && results.length === 0 && (
            <div className="px-3.5 py-3 text-xs text-[#64748B]">
              No matching places found. Try a broader query or enter latitude and longitude manually below.
            </div>
          )}

          {!loading &&
            !error &&
            results.map((item) => (
              <button
                key={item.placeId}
                type="button"
                role="option"
                aria-selected={false}
                onClick={() => {
                  onSelectPlace(item);
                  setQuery(item.shortName);
                  setOpen(false);
                }}
                className="w-full text-left px-3.5 py-2.5 hover:bg-[#F8FAFF] border-b last:border-b-0 border-[#F1F5F9] flex items-start gap-2.5 cursor-pointer transition-colors"
              >
                <MapPin className="h-4 w-4 text-[#3B5BDB] shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-[#0F172A] truncate">
                    {item.shortName}
                  </p>
                  <p className="text-[11px] text-[#64748B] line-clamp-1">
                    {item.displayName}
                  </p>
                  <p className="text-[10px] font-mono text-[#94A3B8] mt-0.5 tabular-nums">
                    {item.lat.toFixed(5)}, {item.lng.toFixed(5)}
                  </p>
                </div>
              </button>
            ))}
        </div>
      )}
    </div>
  );
};
