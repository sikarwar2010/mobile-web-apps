"use client"

import { useI18n } from "@/lib/i18n/i18n-provider"
import {
  GoogleMapsError,
  loadGoogleMaps,
  onGoogleMapsRejected,
  type GoogleMap,
  type GoogleMarker,
} from "@/lib/maps/google-maps-loader"
import { isMapCoordinate } from "@workspace/validation"
import { MapPin } from "lucide-react"
import { useEffect, useRef, useState } from "react"

const API_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?.trim() ?? ""

const MESSAGES = {
  missing: "GPS coordinates were not captured for this survey.",
  invalid: "The saved coordinates are not valid, so they cannot be shown on a map.",
  noKey: "The map is not set up for this website. You can still open the location in Google Maps.",
  rejected: "Google Maps refused this website. Ask an administrator to check the web map key.",
  network: "The map could not load. Check your connection and reload the page.",
} as const

function OpenInGoogleMaps({ href }: { href: string }) {
  const { t } = useI18n()
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="pointer-events-auto inline-flex items-center gap-1 rounded-lg border border-white/60 bg-white/85 px-3 py-1.5 text-[11px] font-semibold text-emerald-700 shadow-sm backdrop-blur-md transition-colors hover:bg-white dark:border-white/15 dark:bg-slate-900/85 dark:text-emerald-300 dark:hover:bg-slate-900"
    >
      <MapPin className="size-3" aria-hidden />
      {t("Open in Google Maps")}
    </a>
  )
}

function GisFallback({ coordinates, message, link }: { coordinates: string; message: string; link?: string }) {
  return (
    <div className="relative flex h-64 items-center justify-center overflow-hidden rounded-xl border border-white/40 bg-linear-to-br from-sky-100/80 via-indigo-50/60 to-violet-100/70 md:h-72 dark:border-white/10 dark:from-slate-900 dark:via-indigo-950/40 dark:to-violet-950/50">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(99,102,241,0.18),transparent_45%),radial-gradient(circle_at_70%_80%,rgba(16,185,129,0.14),transparent_40%)]" />
      <div className="relative z-10 flex flex-col items-center gap-3">
        <span className="relative flex size-14 items-center justify-center">
          <span className="absolute inset-0 animate-ping rounded-full bg-emerald-400/30" />
          <span className="relative flex size-12 items-center justify-center rounded-full border border-white/60 bg-white/70 shadow-lg backdrop-blur-md dark:border-white/20 dark:bg-slate-900/70">
            <MapPin className="size-6 text-emerald-600 dark:text-emerald-400" />
          </span>
        </span>
        <p className="max-w-[16rem] text-center text-xs font-medium text-slate-700 dark:text-slate-200">
          {coordinates}
        </p>
        {link ? <OpenInGoogleMaps href={link} /> : null}
      </div>
      <div className="absolute right-3 bottom-3 left-3 rounded-lg border border-amber-300/60 bg-amber-50/90 px-3 py-2 text-[11px] font-medium text-amber-900 backdrop-blur-md dark:border-amber-800/50 dark:bg-amber-950/70 dark:text-amber-100">
        {message}
      </div>
    </div>
  )
}

/** Survey location on a Google map, or the coordinates with the reason when the map cannot be shown. */
export function GisMap({
  latitude,
  longitude,
  coordinates,
}: {
  latitude: number | null
  longitude: number | null
  coordinates: string
}) {
  const { t } = useI18n()
  if (latitude === null || longitude === null) {
    return <GisFallback coordinates={coordinates} message={t(MESSAGES.missing)} />
  }
  if (!isMapCoordinate(latitude, longitude)) {
    return <GisFallback coordinates={coordinates} message={t(MESSAGES.invalid)} />
  }
  const link = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${latitude},${longitude}`)}`
  if (!API_KEY) return <GisFallback coordinates={coordinates} message={t(MESSAGES.noKey)} link={link} />
  return <LiveMap latitude={latitude} longitude={longitude} coordinates={coordinates} link={link} />
}

function LiveMap({
  latitude,
  longitude,
  coordinates,
  link,
}: {
  latitude: number
  longitude: number
  coordinates: string
  link: string
}) {
  const { t } = useI18n()
  const frame = useRef<HTMLDivElement>(null)
  const drawn = useRef<{ map: GoogleMap; marker: GoogleMarker } | null>(null)
  const [visible, setVisible] = useState(false)
  const [ready, setReady] = useState(false)
  const [failure, setFailure] = useState<"rejected" | "network" | null>(null)

  // Every map drawn is billed, so one that nobody scrolls to is never loaded.
  useEffect(() => {
    const element = frame.current
    if (!element) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        setVisible(true)
        observer.disconnect()
      },
      { rootMargin: "200px" }
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => onGoogleMapsRejected(() => setFailure("rejected")), [])

  useEffect(() => {
    if (!visible) return
    const position = { lat: latitude, lng: longitude }
    // Another survey in the same view moves the existing map instead of paying for a new one.
    if (drawn.current) {
      drawn.current.map.setCenter(position)
      drawn.current.marker.setPosition(position)
      return
    }
    let cancelled = false
    loadGoogleMaps(API_KEY).then(
      (maps) => {
        if (cancelled || !frame.current) return
        const map = new maps.Map(frame.current, {
          center: position,
          zoom: 17,
          gestureHandling: "cooperative",
          streetViewControl: false,
        })
        // Google's newer marker needs a cloud map ID. This one is supported without extra setup.
        drawn.current = { map, marker: new maps.Marker({ map, position, title: coordinates }) }
        setReady(true)
      },
      (error: unknown) => {
        if (!cancelled) setFailure(error instanceof GoogleMapsError ? error.reason : "network")
      }
    )
    return () => {
      cancelled = true
    }
  }, [visible, latitude, longitude, coordinates])

  if (failure) return <GisFallback coordinates={coordinates} message={t(MESSAGES[failure])} link={link} />

  return (
    <div className="relative h-64 overflow-hidden rounded-xl border border-white/40 bg-slate-100 md:h-72 dark:border-white/10 dark:bg-slate-900">
      <div ref={frame} role="region" aria-label={t("Survey location map")} className="absolute inset-0" />
      {ready ? null : (
        <p
          role="status"
          className="absolute inset-0 flex items-center justify-center text-xs font-medium text-slate-600 dark:text-slate-300"
        >
          {t("Loading map…")}
        </p>
      )}
      <div className="pointer-events-none absolute right-16 bottom-7 left-3 flex flex-wrap items-center gap-2">
        <span className="rounded-lg border border-white/60 bg-white/85 px-3 py-1.5 text-[11px] font-medium text-slate-700 shadow-sm backdrop-blur-md dark:border-white/15 dark:bg-slate-900/85 dark:text-slate-200">
          {coordinates}
        </span>
        <OpenInGoogleMaps href={link} />
      </div>
    </div>
  )
}
