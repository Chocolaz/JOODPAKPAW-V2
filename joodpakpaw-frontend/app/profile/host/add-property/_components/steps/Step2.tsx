'use client'

import { useEffect, useState, useCallback, useRef } from 'react'
import {
  APIProvider,
  Map as GoogleMapView,
  Marker,
  MapMouseEvent,
  useMapsLibrary,
} from '@vis.gl/react-google-maps'
import { MapPin, Loader2 } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { useAddProperty } from '../../_context/AddPropertyContext'
import { StepNavigation } from '../StepNavigation'
import { AddressComponents } from '@/types'

const DEFAULT_CENTER = { lat: 13.736717, lng: 100.523186 }
const THAILAND_BOUNDS = {
  north: 20.5,
  south: 5.5,
  west: 97.5,
  east: 105.5,
}
const MAPS_LIBRARIES: ('places' | 'geocoding')[] = ['places', 'geocoding']

function stripProvince(name: string): string {
  return name
    .replace(/^(Chang\s*Wat|Changwat|จังหวัด|จ\.)\s*/i, '')
    .replace(/\s*(Chang\s*Wat|Changwat|จังหวัด|Province)$/i, '')
    .trim()
}

function stripDistrict(name: string): string {
  return name
    .replace(/^(Khet|Amphoe|อำเภอ|เขต|อ\.)\s*/i, '')
    .replace(/\s*(Khet|Amphoe|อำเภอ|เขต|District)$/i, '')
    .trim()
}

function Step2MapContent({
  center,
  setCenter,
  address,
  setAddress,
  isLocating,
  isGeocoding,
  setIsGeocoding,
}: {
  center: { lat: number; lng: number }
  setCenter: (pos: { lat: number; lng: number }) => void
  address: string
  setAddress: (val: string) => void
  isLocating: boolean
  isGeocoding: boolean
  setIsGeocoding: (val: boolean) => void
}) {
  const { formData, updateField } = useAddProperty()
  const placesLib = useMapsLibrary('places')
  const geocodingLib = useMapsLibrary('geocoding')
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const searchBoxRef = useRef<google.maps.places.SearchBox | null>(null)

  const reverseGeocode = useCallback(
    (lat: number, lng: number) => {
      if (!geocodingLib) return
      setIsGeocoding(true)
      const geocoder = new geocodingLib.Geocoder()
      geocoder.geocode(
        { location: { lat, lng }, language: 'en' },
        (results, status) => {
          setIsGeocoding(false)
          if (status === 'OK' && results && results.length > 0) {
            const place = results[0]
            const components: AddressComponents = {}

            place.address_components.forEach((c) => {
              const types = c.types
              if (types.includes('country')) components.country = c.long_name
              if (types.includes('administrative_area_level_1')) {
                components.province = /krung\s*thep/i.test(c.long_name)
                  ? 'Bangkok'
                  : stripProvince(c.long_name)
              }
              if (types.includes('administrative_area_level_2')) {
                components.district = stripDistrict(c.long_name)
              }
              if (
                types.includes('sublocality_level_1') &&
                !components.district
              ) {
                components.district = stripDistrict(c.long_name)
              }
              if (
                types.includes('administrative_area_level_3') &&
                !components.district
              ) {
                components.district = stripDistrict(c.long_name)
              }
              if (types.includes('locality') && !components.district) {
                components.district = stripDistrict(c.long_name)
              }
              if (types.includes('route')) components.route = c.long_name
              if (types.includes('street_number')) {
                components.street_number = c.long_name
              }
              if (types.includes('postal_code')) {
                components.zipcode = c.long_name
              }
            })

            if (
              components.district?.toLowerCase() === 'mueang' &&
              components.province
            ) {
              components.district = `Mueang ${components.province}`
            }

            updateField('country', components.country || '')
            updateField('province', components.province || '')
            updateField('district', components.district || '')
            updateField('geocodedProvince', components.province || '')
            updateField('geocodedDistrict', components.district || '')
            updateField(
              'address',
              `${components.street_number || ''} ${components.route || ''}`.trim()
            )
            updateField('zipcode', components.zipcode || '')
            setAddress(place.formatted_address || '')
          }
        }
      )
    },
    [geocodingLib, setAddress, setIsGeocoding, updateField]
  )

  // Attach Google Places SearchBox to the input element once places library loads
  useEffect(() => {
    if (!placesLib || !searchInputRef.current) return
    const box = new placesLib.SearchBox(searchInputRef.current)
    searchBoxRef.current = box

    const listener = box.addListener('places_changed', () => {
      const places = box.getPlaces()
      const loc = places?.[0]?.geometry?.location
      if (!loc) return
      const lat = loc.lat()
      const lng = loc.lng()
      setCenter({ lat, lng })
      updateField('latitude', String(lat))
      updateField('longitude', String(lng))
      setAddress(places?.[0]?.formatted_address || '')
      reverseGeocode(lat, lng)
    })

    return () => {
      listener.remove()
      searchBoxRef.current = null
    }
  }, [placesLib, reverseGeocode, setAddress, setCenter, updateField])

  // Trigger reverse geocode if geolocation populated lat/lng before geocoding library loaded
  useEffect(() => {
    if (!geocodingLib) return
    if (formData.latitude && formData.longitude && !formData.country) {
      reverseGeocode(Number(formData.latitude), Number(formData.longitude))
    }
  }, [
    geocodingLib,
    formData.latitude,
    formData.longitude,
    formData.country,
    reverseGeocode,
  ])

  const applyCoordinate = useCallback(
    (lat: number, lng: number) => {
      setCenter({ lat, lng })
      updateField('latitude', String(lat))
      updateField('longitude', String(lng))
      reverseGeocode(lat, lng)
    },
    [reverseGeocode, setCenter, updateField]
  )

  const handleMapClick = (e: MapMouseEvent) => {
    if (!e.detail.latLng) return
    applyCoordinate(e.detail.latLng.lat, e.detail.latLng.lng)
  }

  const handleMarkerDragEnd = (e: google.maps.MapMouseEvent) => {
    if (!e.latLng) return
    applyCoordinate(e.latLng.lat(), e.latLng.lng())
  }

  return (
    <>
      <Input
        ref={searchInputRef}
        placeholder="Search location..."
        value={address}
        onChange={(e) => setAddress(e.target.value)}
        className="w-full mb-3 border-border rounded-xl"
      />

      <div className="relative w-full h-[380px] rounded-2xl overflow-hidden border border-border">
        <GoogleMapView
          style={{ width: '100%', height: '100%' }}
          defaultCenter={center}
          center={center}
          defaultZoom={15}
          gestureHandling="greedy"
          streetViewControl={false}
          mapTypeControl={false}
          fullscreenControl={false}
          restriction={{
            latLngBounds: THAILAND_BOUNDS,
            strictBounds: true,
          }}
          onClick={handleMapClick}
        >
          <Marker position={center} draggable onDragEnd={handleMarkerDragEnd} />
        </GoogleMapView>

        {isLocating && (
          <div className="absolute inset-0 bg-white/95 flex flex-col items-center justify-center gap-2">
            <Loader2 className="w-6 h-6 animate-spin text-deep-teal" />
            <span className="text-sm font-medium text-deep-teal">
              Getting your location...
            </span>
          </div>
        )}
      </div>

      <div className="flex items-center justify-center gap-1.5 text-neutral-gray text-xs mt-3 h-5">
        {isGeocoding ? (
          <>
            <Loader2 className="w-3 h-3 animate-spin" />
            <span>Updating address...</span>
          </>
        ) : formData.latitude && formData.longitude ? (
          formData.country === 'Thailand' ? (
            <span className="text-positive-green font-medium">
              Location set — click the map or drag the pin to fine-tune
            </span>
          ) : (
            <span className="text-red-600 font-medium">
              We currently only support properties in Thailand
            </span>
          )
        ) : (
          <span>Search for an address or drag the pin to your property</span>
        )}
      </div>
    </>
  )
}

export function Step2({
  onNext,
  onBack,
}: {
  onNext: () => void
  onBack: () => void
}) {
  const { formData, updateField } = useAddProperty()
  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || ''

  const [center, setCenter] = useState({
    lat: Number(formData.latitude) || DEFAULT_CENTER.lat,
    lng: Number(formData.longitude) || DEFAULT_CENTER.lng,
  })
  const [address, setAddress] = useState(formData.address || '')
  const [isLocating, setIsLocating] = useState(false)
  const [isGeocoding, setIsGeocoding] = useState(false)

  // Missing-key fallback defaults so hosts can still enter coordinates/address manually
  useEffect(() => {
    if (apiKey) return
    if (!formData.country) updateField('country', 'Thailand')
    if (!formData.latitude) updateField('latitude', String(DEFAULT_CENTER.lat))
    if (!formData.longitude) {
      updateField('longitude', String(DEFAULT_CENTER.lng))
    }
  }, [apiKey, formData.country, formData.latitude, formData.longitude, updateField])

  useEffect(() => {
    if (!apiKey || formData.latitude || formData.longitude) return
    if (!navigator.geolocation) return

    let cancelled = false
    queueMicrotask(() => {
      if (!cancelled) setIsLocating(true)
    })

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (cancelled) return
        const { latitude: lat, longitude: lng } = pos.coords
        setCenter({ lat, lng })
        updateField('latitude', String(lat))
        updateField('longitude', String(lng))
        setIsLocating(false)
      },
      () => {
        if (!cancelled) setIsLocating(false)
      }
    )

    return () => {
      cancelled = true
    }
  }, [apiKey, formData.latitude, formData.longitude, updateField])

  if (!apiKey) {
    return (
      <>
        <div className="w-full mt-5 pb-24 max-w-xl mx-auto">
          <div className="text-center mb-5">
            <h3 className="text-deep-teal">Where is your property located?</h3>
            <p className="text-neutral-gray text-sm mt-1">
              Enter your address and coordinates manually (within Thailand).
            </p>
          </div>

          <div className="rounded-2xl border border-border bg-off-white/60 p-5 space-y-4">
            <div className="flex items-center gap-2 text-sm text-deep-teal font-medium">
              <MapPin className="w-4 h-4 text-accent-orange" strokeWidth={1.5} />
              <span>Map preview unavailable — manual address entry enabled</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-neutral-gray mb-1">
                  Province
                </label>
                <Input
                  value={formData.province || ''}
                  onChange={(e) => updateField('province', e.target.value)}
                  placeholder="e.g. Bangkok"
                  className="bg-white rounded-xl border-border"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-gray mb-1">
                  District
                </label>
                <Input
                  value={formData.district || ''}
                  onChange={(e) => updateField('district', e.target.value)}
                  placeholder="e.g. Watthana"
                  className="bg-white rounded-xl border-border"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-gray mb-1">
                Street address
              </label>
              <Input
                value={formData.address || ''}
                onChange={(e) => {
                  setAddress(e.target.value)
                  updateField('address', e.target.value)
                }}
                placeholder="House number, street, soi"
                className="bg-white rounded-xl border-border"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-neutral-gray mb-1">
                  Zipcode
                </label>
                <Input
                  value={formData.zipcode || ''}
                  onChange={(e) => updateField('zipcode', e.target.value)}
                  placeholder="10110"
                  className="bg-white rounded-xl border-border"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-gray mb-1">
                  Latitude
                </label>
                <Input
                  type="number"
                  step="any"
                  value={formData.latitude || ''}
                  onChange={(e) => updateField('latitude', e.target.value)}
                  placeholder="13.736717"
                  className="bg-white rounded-xl border-border tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-gray mb-1">
                  Longitude
                </label>
                <Input
                  type="number"
                  step="any"
                  value={formData.longitude || ''}
                  onChange={(e) => updateField('longitude', e.target.value)}
                  placeholder="100.523186"
                  className="bg-white rounded-xl border-border tabular-nums"
                />
              </div>
            </div>
          </div>
        </div>

        <StepNavigation
          onBack={onBack}
          onNext={onNext}
          isNextDisabled={
            !formData.latitude ||
            !formData.longitude ||
            formData.country !== 'Thailand'
          }
        />
      </>
    )
  }

  return (
    <>
      <div className="w-full text-center mt-5 pb-24">
        <h3 className="text-deep-teal">Where is your property located?</h3>
        <p className="mb-4 text-neutral-gray text-sm mt-1">
          Drag the marker or search to choose your location (within Thailand).
        </p>

        <APIProvider apiKey={apiKey} libraries={MAPS_LIBRARIES}>
          <Step2MapContent
            center={center}
            setCenter={setCenter}
            address={address}
            setAddress={setAddress}
            isLocating={isLocating}
            isGeocoding={isGeocoding}
            setIsGeocoding={setIsGeocoding}
          />
        </APIProvider>
      </div>

      <StepNavigation
        onBack={onBack}
        onNext={onNext}
        isNextDisabled={
          !formData.latitude ||
          !formData.longitude ||
          isGeocoding ||
          formData.country !== 'Thailand'
        }
      />
    </>
  )
}
