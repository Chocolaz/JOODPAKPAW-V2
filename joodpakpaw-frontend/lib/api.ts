// lib/api.ts
import request from './apiClient'
export { signOut } from './authApi'
import {
  compressFormDataImages,
  compressImagesToWebP,
  compressImageToWebP,
} from './imageCompression'
import {
  BookingRequestBody,
  CreatePropertyResponse,
  FacilitiesResponse,
  ForgotPasswordCredentials,
  HostPropertiesResponse,
  PetProfile,
  PetProfilesResponse,
  PetSizeCategoriesResponse,
  PetsResponse,
  ProfileResponse,
  Property,
  PropertyFormData,
  ResetPasswordCredentials,
  RoomCategoryFormData,
  RoomCategoriesResponse,
  RoomCategories,
  SignInCredentials,
  SignInResponse,
  SignUpCredentials,
  VerifyOtpCredentials,
  Booking,
  BookingsResponse,
  BookingsPaginatedResponse,
  FullBookingDetail, // Added FullBookingDetail
  HostBookingDetail,
  NotificationsResponse,
  FavoriteFoldersResponse, // Added FavoriteFoldersResponse
  PetBreedsResponse,
  RoomCategoryCalendarItem,
  RoomCategoryCalendarsResponse,
  ApiResponse,
  BookingStatus,
  BookingErrorCode,
} from '@/types'
export type { ApiResponse, BookingStatus, BookingErrorCode }

// Flexible envelope mirroring JoodPakPaw V2 REST API responses
interface RawApiPayload {
  code?: string
  message?: string
  data?: RawApiPayload
  folder?: RawApiPayload
  report?: RawApiPayload
  pagination?: {
    page: number
    limit: number
    totalRows: number
    totalPages: number
  }
  attributes?: {
    type?: string
    status?: string
    approvedCount?: number
    pendingCount?: number
    rejectedCount?: number
    [key: string]: unknown
  }
  page?: number
  limit?: number
  totalRows?: number
  totalPages?: number
  orderBy?: string
  sort?: string
  meta?: RecommendationMeta
  id?: number
  actionLogs?: unknown[]
  booking?: Booking
  bookings?: Booking[]
  calendars?: RoomCategoryCalendarItem[]
  chatRoom?: unknown
  chatRooms?: unknown[]
  facilities?: unknown[]
  favoriteFolders?: unknown[]
  host?: unknown
  notifications?: unknown[]
  petBreeds?: unknown[]
  petProfile?: PetProfile
  petProfiles?: PetProfile[]
  pets?: unknown[]
  petSizeCategories?: unknown[]
  properties?: Property[]
  property?: Property
  provinces?: unknown[]
  reportCategories?: unknown[]
  reports?: unknown[]
  reviews?: unknown[]
  roomCategories?: RoomCategories[]
  roomCategory?: RoomCategories
  users?: unknown[]
  verification?: unknown
  verifications?: unknown[]
  [key: string]: unknown
}
type RawApiEnvelope = RawApiPayload

function unwrapEntity<T>(value: unknown): T {
  return value as T
}

function unwrapList<T>(...candidates: unknown[]): T[] {
  for (const c of candidates) {
    if (Array.isArray(c)) return c as T[]
  }
  return []
}
export const BOOKING_ERROR_CODES = {
  ALREADY_EXISTS_OR_CONFLICT: 'B-4001',
  SELF_BOOKING_PROHIBITED: 'B-4002',
  WINDOW_EXPIRED_OR_INVALID_DATES: 'B-4003',
  CAPACITY_OR_ELIGIBILITY_ERROR: 'B-4004',
  FORBIDDEN_IDOR: 'A-3007',
  VALIDATION_ERROR: 'T-2007',
  NOT_FOUND: 'DB-1002',
} as const
import { FavoriteFolderDetail } from '@/types/favorite'
import type {
  PropertiesResponse,
  RecommendationMeta,
  MlSampleProperty,
  MlSampleUser,
  MlStatusResponse,
  MlRefreshResponse,
  PaginationInfo,
} from '@/types/property'
import type { HostProfileResponse, HostReviewsResponse } from '@/types/hostProfile'
import type { AdminReportsResponse, AdminReportDetail, ReportAction } from '@/types/adminReport'
import type { ReportCategoriesResponse } from '@/types/report'
import type { VerificationData, VerificationResponse } from '@/types/verification'
import type {
  ChatUser,
  ChatMessage,
  ChatRoom,
  ChatRoomsResponse,
  ChatRoomDetail,
} from '@/types/chat'
import type {
  AdminVerificationSummary,
  AdminVerificationDetail,
  AdminVerificationsResponse,
} from '@/types/adminVerification'
import type { AdminActionLogsResponse } from '@/types/adminActionLog'

// --- Auth Functions ---
export const signIn = async (
  credentials: SignInCredentials
): Promise<SignInResponse> => {
  const res = await request<SignInResponse>({
    endpoint: 'api/v1/auth/sign-in',
    method: 'POST',
    body: credentials,
    errorContext: 'Sign-in',
  })
  return {
    ...res,
    accessToken: res.data?.accessToken || res.accessToken,
    refreshToken: res.data?.refreshToken || res.refreshToken,
    expiresIn: res.data?.expiresIn || res.expiresIn,
    tokenType: res.data?.tokenType || res.tokenType,
    user: res.data?.user || res.user,
  }
}

export const signUp = (credentials: SignUpCredentials) => {
  const payload = {
    ...credentials,
    firstName: credentials.firstName || credentials.firstname,
    lastName: credentials.lastName || credentials.lastname,
    firstname: credentials.firstname || credentials.firstName,
    lastname: credentials.lastname || credentials.lastName,
  }
  return request({
    endpoint: 'api/v1/auth/sign-up',
    method: 'POST',
    body: payload,
    errorContext: 'Sign-up',
  })
}

export const verifyOtp = async (
  credentials: VerifyOtpCredentials
): Promise<SignInResponse> => {
  const res = await request<SignInResponse>({
    endpoint: 'api/v1/auth/verify-otp',
    method: 'POST',
    body: credentials,
    errorContext: 'OTP Verification',
  })
  return {
    ...res,
    accessToken: res.data?.accessToken || res.accessToken,
    refreshToken: res.data?.refreshToken || res.refreshToken,
    expiresIn: res.data?.expiresIn || res.expiresIn,
    tokenType: res.data?.tokenType || res.tokenType,
    user: res.data?.user || res.user,
  }
}

export const resendOtp = (credentials: { email: string }) => {
  return request({
    endpoint: 'api/v1/auth/resend-otp',
    method: 'POST',
    body: credentials,
    errorContext: 'Resend OTP',
  })
}

export const forgotPassword = (credentials: ForgotPasswordCredentials) => {
  return request({
    endpoint: 'api/v1/auth/forgot-password',
    method: 'POST',
    body: credentials,
    errorContext: 'Forgot Password',
  })
}

export const resetPassword = (credentials: ResetPasswordCredentials) => {
  return request({
    endpoint: 'api/v1/auth/reset-password',
    method: 'POST',
    body: credentials,
    errorContext: 'Reset Password',
  })
}

// --- User Functions ---
export const getProfile = async (): Promise<ProfileResponse> => {
  const res = await request<RawApiEnvelope>({
    endpoint: 'api/v1/auth/profile',
    method: 'GET',
    requiresAuth: true,
    silentAuth: true,
    errorContext: 'Get Profile',
    cache: 'no-store',
  })
  return {
    code: res?.code ?? 'S-0000',
    message: res?.message ?? 'Success',
    data: unwrapEntity<ProfileResponse['data']>(res?.data || res),
  }
}

export const updateUserProfile = async (userId: string, formData: FormData) => {
  const compressedFormData = await compressFormDataImages(formData)
  return request({
    endpoint: `api/v1/users/${userId}`,
    method: 'PUT',
    body: compressedFormData,
    requiresAuth: true,
    errorContext: 'Update Profile',
  })
}

export const getAllPetProfiles = async (): Promise<PetProfilesResponse> => {
  const res = await request<RawApiEnvelope>({
    endpoint: 'api/v1/profiles/pet-profiles/all',
    method: 'GET',
    requiresAuth: true,
    errorContext: 'Get All Pet Profiles',
  })
  const petProfiles = unwrapList<PetProfile>(res?.data?.petProfiles, res?.data, res?.petProfiles)
  return {
    ...res,
    petProfiles,
    data: { petProfiles },
  }
}

export const getPetProfileById = async (id: string): Promise<PetProfile> => {
  const res = await request<RawApiEnvelope>({
    endpoint: `api/v1/profiles/pet-profiles/${id}`,
    method: 'GET',
    requiresAuth: true,
    errorContext: 'Get Pet Profile By Id',
  })
  return (res?.data?.petProfile ?? res?.data ?? res) as PetProfile
}

export const createPetProfile = async (formData: FormData) => {
  const compressedFormData = await compressFormDataImages(formData)
  const res = await request<RawApiEnvelope>({
    endpoint: 'api/v1/profiles/pet-profiles',
    method: 'POST',
    body: compressedFormData,
    requiresAuth: true,
    errorContext: 'Create Pet Profile',
  })
  const petProfile = res?.data?.petProfile ?? res?.data ?? res
  return {
    ...res,
    petProfile,
    data: res?.data ?? { petProfile },
  }
}

export const updatePetProfile = async (id: string, formData: FormData) => {
  const compressedFormData = await compressFormDataImages(formData)
  const res = await request<RawApiEnvelope>({
    endpoint: `api/v1/profiles/pet-profiles/${id}`,
    method: 'PUT',
    body: compressedFormData,
    requiresAuth: true,
    errorContext: 'Update Pet Profile',
  })
  const petProfile = res?.data?.petProfile ?? res?.data ?? res
  return {
    ...res,
    petProfile,
    data: res?.data ?? { petProfile },
  }
}

export const deletePetProfile = async (id: string): Promise<void> => {
  await request<void>({
    endpoint: `api/v1/profiles/pet-profiles/${id}`,
    method: 'DELETE',
    requiresAuth: true,
    errorContext: 'Delete Pet Profile',
  })
}

// --- Property Functions ---
export const getProperties = async (
  page: number,
  limit: number,
  options?: {
    minRating?: number
    sortBy?: string
    days?: number
    search?: string
    province?: string
    petTypes?: string
    minPrice?: string | number
    maxPrice?: string | number
    checkIn?: string
    checkOut?: string
    petSizeCategoryId?: string | number
    petProfileIds?: string
    facilities?: string
    propertyType?: string
    propertyTypeId?: string | number
    lat?: number
    lng?: number
    signal?: AbortSignal
  }
): Promise<PropertiesResponse> => {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  })

  if (options?.minRating != null) params.append('minRating', String(options.minRating))
  if (options?.sortBy) params.append('sortBy', options.sortBy)
  if (options?.days != null) params.append('days', String(options.days))
  if (options?.search) params.append('search', options.search)
  if (options?.province) params.append('province', options.province)
  if (options?.petTypes) params.append('petTypes', options.petTypes)
  if (options?.minPrice != null && options.minPrice !== '') params.append('minPrice', String(options.minPrice))
  if (options?.maxPrice != null && options.maxPrice !== '') params.append('maxPrice', String(options.maxPrice))
  if (options?.checkIn) params.append('checkIn', options.checkIn)
  if (options?.checkOut) params.append('checkOut', options.checkOut)
  if (options?.petSizeCategoryId != null && options.petSizeCategoryId !== '') {
    params.append('petSizeCategoryId', String(options.petSizeCategoryId))
  }
  if (options?.petProfileIds) params.append('petProfileIds', options.petProfileIds)
  if (options?.facilities) params.append('facilities', options.facilities)
  if (options?.propertyType) params.append('propertyType', options.propertyType)
  if (options?.propertyTypeId != null && options.propertyTypeId !== '') {
    params.append('propertyTypeId', String(options.propertyTypeId))
  }
  if (
    typeof options?.lat === 'number' &&
    Number.isFinite(options.lat) &&
    typeof options?.lng === 'number' &&
    Number.isFinite(options.lng)
  ) {
    params.append('lat', String(options.lat))
    params.append('lng', String(options.lng))
  }

  const res = await request<RawApiEnvelope>({
    endpoint: `api/v1/properties?${params.toString()}`,
    method: 'GET',
    errorContext: 'Get Properties',
    sendAuthIfAvailable: true,
    signal: options?.signal,
  })

  const propertiesList: Property[] = Array.isArray(res?.data)
    ? res.data
    : Array.isArray(res?.data?.properties)
    ? res.data.properties
    : Array.isArray(res?.properties)
    ? res.properties
    : []

  const pagination = res?.pagination || {
    page: res?.page || page,
    limit: res?.limit || limit,
    totalRows: res?.totalRows ?? propertiesList.length,
    totalPages: res?.totalPages ?? (propertiesList.length > 0 ? 1 : 0),
  }

  return {
    ...res,
    data: propertiesList,
    pagination,
    totalRows: pagination.totalRows,
    totalPages: pagination.totalPages,
    limit: pagination.limit,
    page: pagination.page,
  }
}

export interface FeaturedSectionsData {
  topRated: Property[]
  topRatedTotal: number
  bestValue: Property[]
  bestValueTotal: number
  newListings: Property[]
  newListingsTotal: number
  trending: Property[]
  trendingTotal: number
  dogFriendly: Property[]
  dogFriendlyTotal: number
  catFriendly: Property[]
  catFriendlyTotal: number
  allProperties: Property[]
  allPropertiesTotal: number
  allPropertiesTotalPages: number
}

export const getFeaturedSections = async (): Promise<FeaturedSectionsData> => {
  const res = (await request<FeaturedSectionsData>({
    endpoint: 'api/v1/properties/featured-sections',
    method: 'GET',
    errorContext: 'Get Featured Sections',
    sendAuthIfAvailable: true,
  })) as unknown as { data: FeaturedSectionsData }
  return res.data
}

export const getPropertyById = async (
  propertyId: string
): Promise<{ property: Property; data?: { property: Property } }> => {
  const res = await request<RawApiEnvelope>({
    endpoint: `api/v1/properties/${propertyId}`,
    method: 'GET',
    sendAuthIfAvailable: true,
    errorContext: 'Get Property By Id',
  })
  const property = unwrapEntity<Property>(res?.data?.property ?? res?.data ?? res?.property)
  return {
    ...res,
    property,
    data: { property },
  }
}

export const getHostProfile = async (
  hostId: string,
  signal?: AbortSignal
): Promise<HostProfileResponse> => {
  const res = await request<RawApiEnvelope>({
    endpoint: `api/v1/properties/hosts/${hostId}/profile`,
    method: 'GET',
    sendAuthIfAvailable: true,
    errorContext: 'Get Host Profile',
    signal,
  })
  const host = unwrapEntity<import('@/types').HostProfile>(res?.data?.host ?? res?.data ?? res?.host)
  return {
    ...res,
    host,
    data: { host },
  }
}

// --- Verification ---
export const getVerificationStatus = async (): Promise<VerificationResponse> => {
  const res = await request<RawApiEnvelope>({
    endpoint: 'api/v1/user-verifications/me',
    method: 'GET',
    requiresAuth: true,
    errorContext: 'Get Verification Status',
  })
  const rawVerification =
    res?.data?.verification !== undefined
      ? res.data.verification
      : res?.verification !== undefined
      ? res.verification
      : res?.data !== undefined
      ? res.data
      : null
  return { verification: rawVerification ? unwrapEntity<VerificationData>(rawVerification) : null }
}

export const submitVerification = async (
  idPhoto: File,
  selfieWithId: File
): Promise<{ verification: VerificationData; autoApproved?: boolean }> => {
  const [compressedIdPhoto, compressedSelfie] = await Promise.all([
    compressImageToWebP(idPhoto),
    compressImageToWebP(selfieWithId),
  ])
  const formData = new FormData()
  formData.append('idPhoto', compressedIdPhoto)
  formData.append('selfieWithId', compressedSelfie)
  return request<{ verification: VerificationData; autoApproved?: boolean }>({
    endpoint: 'api/v1/user-verifications',
    method: 'POST',
    body: formData,
    requiresAuth: true,
    errorContext: 'Submit Verification',
  })
}

export const getHostReviews = async (
  hostId: string,
  page = 1,
  limit = 10,
  signal?: AbortSignal
): Promise<HostReviewsResponse> => {
  const res = await request<RawApiEnvelope>({
    endpoint: `api/v1/properties/hosts/${hostId}/reviews?page=${page}&limit=${limit}`,
    method: 'GET',
    sendAuthIfAvailable: true,
    errorContext: 'Get Host Reviews',
    signal,
  })
  const reviewsList = unwrapList<import('@/types').HostReview>(
    res?.data,
    res?.data?.reviews,
    res?.reviews
  )

  const pagination = res?.pagination || {
    page,
    limit,
    totalRows: res?.totalRows ?? reviewsList.length,
    totalPages: res?.totalPages ?? (reviewsList.length > 0 ? 1 : 0),
  }

  return {
    ...res,
    data: reviewsList,
    reviews: reviewsList,
    pagination,
    totalRows: pagination.totalRows,
    totalPages: pagination.totalPages,
  }
}

export const getRecommendedProperties = async (
  page = 1,
  limit = 20,
  options?: { lat?: number | null; lng?: number | null }
): Promise<PropertiesResponse> => {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  })
  if (
    typeof options?.lat === 'number' &&
    Number.isFinite(options.lat) &&
    typeof options?.lng === 'number' &&
    Number.isFinite(options.lng)
  ) {
    params.set('lat', String(options.lat))
    params.set('lng', String(options.lng))
  }

  const res = await request<RawApiEnvelope>({
    endpoint: `api/v1/properties/recommend?${params.toString()}`,
    method: 'GET',
    sendAuthIfAvailable: true,
    errorContext: 'Get Recommended Properties',
  })
  const propertiesList: Property[] = Array.isArray(res?.data)
    ? res.data
    : Array.isArray(res?.data?.properties)
    ? res.data.properties
    : Array.isArray(res?.properties)
    ? res.properties
    : []

  const pagination = res?.pagination || {
    page,
    limit,
    totalRows: res?.totalRows ?? propertiesList.length,
    totalPages: res?.totalPages ?? (propertiesList.length > 0 ? 1 : 0),
  }

  return {
    ...res,
    data: propertiesList,
    pagination,
    meta: res?.meta,
    totalRows: pagination.totalRows,
    totalPages: pagination.totalPages,
    limit: pagination.limit,
    page: pagination.page,
  }
}

export const getPropertyRecommendations = async (
  propertyId: string | number,
  limit = 12
): Promise<HostPropertiesResponse> => {
  const res = await request<RawApiEnvelope>({
    endpoint: `api/v1/properties/recommend/property/${propertyId}?limit=${limit}`,
    method: 'GET',
    sendAuthIfAvailable: true,
    errorContext: 'Get Property Recommendations',
  })
  const properties = unwrapList<Property>(res?.data?.properties, res?.data, res?.properties)
  return {
    ...res,
    properties,
    data: { properties },
    meta: res?.meta,
  }
}

export const getPropertiesByIds = async (
  ids: (number | string)[]
): Promise<Property[]> => {
  const uniqueIds: number[] = []
  const seen = new Set<number>()

  for (const raw of ids) {
    const str = String(raw).trim()
    if (!/^\d+$/.test(str)) continue
    const num = parseInt(str, 10)
    if (!Number.isSafeInteger(num) || num <= 0 || seen.has(num)) continue
    seen.add(num)
    uniqueIds.push(num)
  }

  if (uniqueIds.length === 0) return []

  const chunks: number[][] = []
  for (let i = 0; i < uniqueIds.length; i += 50) {
    chunks.push(uniqueIds.slice(i, i + 50))
  }

  const responses = await Promise.all(
    chunks.map((chunk) =>
      request<RawApiEnvelope>({
        endpoint: `api/v1/properties?ids=${chunk.join(',')}`,
        method: 'GET',
        sendAuthIfAvailable: true,
        errorContext: 'Get Properties By IDs',
      })
    )
  )

  const byId = new Map<number, Property>()
  for (const res of responses) {
    const list: Property[] = Array.isArray(res?.data)
      ? res.data
      : Array.isArray(res?.data?.properties)
      ? res.data.properties
      : []
    for (const prop of list) {
      byId.set(prop.id, prop)
    }
  }

  return uniqueIds.map((id) => byId.get(id)).filter((p): p is Property => p != null)
}

export const trackPropertyView = (propertyId: number): Promise<void> => {
  return request<void>({
    endpoint: `api/v1/user-behaviors/view-property/${propertyId}`,
    method: 'POST',
    requiresAuth: true,
    errorContext: 'Track Property View',
  })
}

export const getHostProperties = async (): Promise<HostPropertiesResponse> => {
  const res = await request<RawApiEnvelope>({
    endpoint: 'api/v1/hosts/properties/all',
    method: 'GET',
    requiresAuth: true,
    errorContext: 'Get Host Properties',
  })
  const properties = unwrapList<Property>(res?.data?.properties, res?.data, res?.properties)
  return {
    ...res,
    properties,
    data: { properties },
  }
}

export const getHostPropertyById = async (
  propertyId: string
): Promise<{ property: Property; data?: { property: Property } }> => {
  const res = await request<RawApiEnvelope>({
    endpoint: `api/v1/hosts/properties/${propertyId}`,
    method: 'GET',
    requiresAuth: true,
    errorContext: 'Get Host Property By Id',
  })
  const property = unwrapEntity<Property>(res?.data?.property ?? res?.data ?? res?.property)
  return {
    ...res,
    property,
    data: { property },
  }
}

export const updateHostPropertyIsActive = async (
  propertyId: string,
  isActive: boolean
): Promise<void> => {
  await request({
    endpoint: `api/v1/hosts/properties/${propertyId}/is-active`,
    method: 'PATCH',
    body: { isActive },
    requiresAuth: true,
    errorContext: 'Update Property Active Status',
  })
}

export const getFacilities = async (): Promise<FacilitiesResponse> => {
  const res = await request<RawApiEnvelope>({
    endpoint: 'api/v1/hosts/facilities/all',
    method: 'GET',
    requiresAuth: true,
    errorContext: 'Get Facilities',
  })
  const facilities = unwrapList<import('@/types').Facility>(res?.data?.facilities, res?.facilities)
  return {
    ...res,
    facilities,
    data: { facilities },
  }
}
export const getAllFacilities = getFacilities

export const getPetTypes = async (): Promise<PetsResponse> => {
  const res = await request<RawApiEnvelope>({
    endpoint: 'api/v1/pets/all',
    method: 'GET',
    requiresAuth: true,
    errorContext: 'Get Pet Types',
  })
  const pets = unwrapList<import('@/types').Pet>(res?.data?.pets, res?.pets)
  return {
    ...res,
    pets,
    data: { pets },
  }
}
export const getAllPets = getPetTypes

export const getPetBreeds = async (petTypeId: number): Promise<PetBreedsResponse> => {
  const res = await request<RawApiEnvelope>({
    endpoint: `api/v1/pets/${petTypeId}/pet-breeds/all`,
    method: 'GET',
    requiresAuth: true,
    errorContext: 'Get Pet Breeds',
  })
  const petBreeds = unwrapList<import('@/types').PetBreed>(res?.data?.petBreeds, res?.petBreeds)
  return {
    ...res,
    petBreeds,
    data: { petBreeds },
  }
}
export const getPetBreedsByTypeId = getPetBreeds

export const getPetSizeCategories = async (): Promise<PetSizeCategoriesResponse> => {
  const res = await request<RawApiEnvelope>({
    endpoint: 'api/v1/pet-size-categories/all',
    method: 'GET',
    sendAuthIfAvailable: true,
    errorContext: 'Get Pet Size Categories',
  })
  const petSizeCategories = unwrapList<import('@/types').PetSizeCategory>(
    res?.data?.petSizeCategories,
    res?.petSizeCategories
  )
  return {
    ...res,
    petSizeCategories,
    data: { petSizeCategories },
  }
}
export const getAllPetSizeCategories = getPetSizeCategories

// --- Chat Functions ---
export const createChatRoom = async (
  participantId: number,
  content?: string,
  propertyIdOrImages?: number | File[],
  images?: File[]
): Promise<ChatRoom> => {
  let propertyId: number | undefined
  let actualImages: File[] | undefined = images

  if (typeof propertyIdOrImages === 'number') {
    propertyId = propertyIdOrImages
  } else if (Array.isArray(propertyIdOrImages)) {
    actualImages = propertyIdOrImages
  }

  const formData = new FormData()
  formData.append('participantId', String(participantId))
  if (content) formData.append('content', content)
  if (propertyId) formData.append('propertyId', String(propertyId))
  if (actualImages && actualImages.length > 0) {
    const compressedImages = await compressImagesToWebP(actualImages)
    compressedImages.forEach((img) => formData.append('images', img))
  }
  const res = await request<RawApiEnvelope>({
    endpoint: 'api/v1/chat-rooms',
    method: 'POST',
    body: formData,
    requiresAuth: true,
    errorContext: 'Create Chat Room',
  })
  return unwrapEntity<ChatRoom>(res?.data?.chatRoom ?? res?.chatRoom ?? res?.data ?? res)
}

export const getChatRooms = async (): Promise<ChatRoomsResponse> => {
  const res = await request<RawApiEnvelope>({
    endpoint: 'api/v1/chat-rooms',
    method: 'GET',
    requiresAuth: true,
    errorContext: 'Get Chat Rooms',
  })
  const rooms = unwrapList<ChatRoom>(res?.data?.chatRooms, res?.chatRooms, res?.data, res)
  return { chatRooms: rooms }
}

export const getChatRoomById = async (id: number): Promise<ChatRoomDetail> => {
  const res = await request<RawApiEnvelope>({
    endpoint: `api/v1/chat-rooms/${id}`,
    method: 'GET',
    requiresAuth: true,
    errorContext: 'Get Chat Room',
  })
  return unwrapEntity<ChatRoomDetail>(res?.data?.chatRoom ?? res?.chatRoom ?? res?.data ?? res)
}

export const sendChatMessage = async (
  roomId: number,
  content: string,
  images?: File[]
): Promise<ChatMessage> => {
  let res: RawApiEnvelope
  if (images && images.length > 0) {
    const compressedImages = await compressImagesToWebP(images)
    const formData = new FormData()
    if (content) formData.append('content', content)
    compressedImages.forEach((img) => formData.append('images', img))
    res = await request<RawApiEnvelope>({
      endpoint: `api/v1/chat-rooms/${roomId}/messages`,
      method: 'POST',
      body: formData,
      requiresAuth: true,
      errorContext: 'Send Message',
    })
  } else {
    res = await request<RawApiEnvelope>({
      endpoint: `api/v1/chat-rooms/${roomId}/messages`,
      method: 'POST',
      body: { content },
      requiresAuth: true,
      errorContext: 'Send Message',
    })
  }
  return unwrapEntity<ChatMessage>(res?.data?.message ?? res?.message ?? res?.data ?? res)
}

export const markChatMessagesAsRead = (roomId: number): Promise<void> => {
  return request<void>({
    endpoint: `api/v1/chat-rooms/${roomId}/messages/read`,
    method: 'PATCH',
    requiresAuth: true,
    errorContext: 'Mark Messages Read',
  })
}

export const deleteChatRoom = (roomId: number): Promise<void> => {
  return request<void>({
    endpoint: `api/v1/chat-rooms/${roomId}`,
    method: 'DELETE',
    requiresAuth: true,
    errorContext: 'Delete Chat Room',
  })
}

export const deleteRoomCategory = (
  propertyId: number,
  roomCategoryId: number
): Promise<void> => {
  return request<void>({
    endpoint: `api/v1/hosts/properties/${propertyId}/room-categories/${roomCategoryId}`,
    method: 'DELETE',
    requiresAuth: true,
    errorContext: 'Delete Room Category',
  })
}

export const createProperty = async (data: PropertyFormData): Promise<CreatePropertyResponse> => {
  const formData = new FormData()

  for (const [key, value] of Object.entries(data)) {
    if (key === 'images') {
      const compressedImages = await compressImagesToWebP((value as File[]) || [])
      compressedImages.forEach((file: File) => {
        formData.append('images', file)
      })
    } else if (key === 'facilities') {
      formData.append('facilities', JSON.stringify(value))
    } else if (value !== null && value !== undefined) {
      formData.append(key, String(value))
    }
  }

  const res = await request<RawApiEnvelope>({
    endpoint: 'api/v1/hosts/properties',
    method: 'POST',
    body: formData,
    requiresAuth: true,
    errorContext: 'Create Property',
  })

  const propertyId = res?.data?.id ?? res?.id ?? 0

  return {
    ...res,
    id: propertyId,
    data: {
      ...res?.data,
      id: propertyId,
    },
  }
}

export const updateProperty = async (propertyId: string, data: FormData) => {
  const compressedFormData = await compressFormDataImages(data)
  return request({
    endpoint: `api/v1/hosts/properties/${propertyId}`,
    method: 'PUT',
    body: compressedFormData,
    requiresAuth: true,
    errorContext: 'Update Property',
  })
}

export const deleteProperty = (propertyId: string): Promise<void> => {
  return request<void>({
    endpoint: `api/v1/hosts/properties/${propertyId}`,
    method: 'DELETE',
    requiresAuth: true,
    errorContext: 'Delete Property',
  })
}

export const createRoomCategory = async (
  propertyId: number,
  data: RoomCategoryFormData
) => {
  const formData = new FormData()

  for (const [key, value] of Object.entries(data)) {
    if (key === 'pets' || key === 'facilities') {
      formData.append(key, JSON.stringify(value))
    } else if (key === 'images') {
      const compressedImages = await compressImagesToWebP((value as File[]) || [])
      compressedImages.forEach((file) => formData.append('images', file))
    } else if (value !== null && value !== undefined) {
      formData.append(key, String(value))
      if (key === 'petSizeCategoryId') {
        formData.append('petSizeCategories', String(value))
      }
    }
  }

  const res = await request<RawApiEnvelope>({
    endpoint: `api/v1/hosts/properties/${propertyId}/room-categories`,
    method: 'POST',
    body: formData,
    requiresAuth: true,
    errorContext: 'Create Room Category',
  })

  const roomCategory = res?.data?.roomCategory || res?.data || res?.roomCategory
  return {
    ...res,
    roomCategory,
    data: res?.data ?? { roomCategory },
  }
}

export const updateRoomCategory = async (
  propertyId: number,
  roomId: number,
  data: import('@/types').EditRoomCategoryFormData
) => {
  const formData = new FormData()
  formData.append('name', data.name)
  formData.append('totalRoom', String(data.totalRoom))
  formData.append('numberOfPets', String(data.numberOfPets))
  formData.append('basePrice', String(data.basePrice))
  formData.append('pets', JSON.stringify(data.pets))
  formData.append('facilities', JSON.stringify(data.facilities))
  formData.append('petSizeCategoryId', String(data.petSizeCategoryId))
  formData.append('petSizeCategories', String(data.petSizeCategoryId))
  const compressedNewImages = await compressImagesToWebP(data.newImages || [])
  compressedNewImages.forEach((file) => formData.append('images', file))
  formData.append('deleteImageIds', JSON.stringify(data.deleteImageIds))

  return request({
    endpoint: `api/v1/hosts/properties/${propertyId}/room-categories/${roomId}`,
    method: 'PUT',
    body: formData,
    requiresAuth: true,
    errorContext: 'Update Room Category',
  })
}

export const getRoomCategories = async (
  propertyId: number
): Promise<RoomCategoriesResponse> => {
  const res = await request<RawApiEnvelope>({
    endpoint: `api/v1/hosts/properties/${propertyId}/room-categories/all`,
    method: 'GET',
    requiresAuth: true,
    errorContext: 'Get Room Categories',
  })
  const roomCategories = unwrapList<RoomCategories>(
    res?.data?.roomCategories,
    res?.data,
    res?.roomCategories
  )
  return {
    ...res,
    roomCategories,
    data: { roomCategories },
  }
}
export const getHostRoomCategories = getRoomCategories

export const searchRoomCategories = async (
  propertyId: number,
  checkInDate: string,
  checkOutDate: string,
  numberOfPets: number,
  petSizeId?: number
): Promise<RoomCategoriesResponse> => {
  const params = new URLSearchParams({
    checkInDate,
    checkOutDate,
    numberOfPets: String(numberOfPets),
  })
  if (petSizeId !== undefined) {
    params.append('petSizeId', String(petSizeId))
  }
  const res = await request<RawApiEnvelope>({
    endpoint: `api/v1/properties/${propertyId}/room-categories/search?${params.toString()}`,
    method: 'GET',
    errorContext: 'Search Room Categories',
  })
  const roomCategories = unwrapList<RoomCategories>(
    res?.data?.roomCategories,
    res?.data,
    res?.roomCategories
  )
  return {
    ...res,
    roomCategories,
    data: { roomCategories },
  }
}

export const getRoomCategoryCalendars = async (
  propertyId: number | string,
  roomId: number | string,
  startDate?: string,
  endDate?: string
): Promise<{ calendars: RoomCategoryCalendarItem[] }> => {
  const query = new URLSearchParams()
  if (startDate) query.append('startDate', startDate)
  if (endDate) query.append('endDate', endDate)
  const qs = query.toString() ? `?${query.toString()}` : ''

  const res = await request<RawApiEnvelope>({
    endpoint: `api/v1/hosts/properties/${propertyId}/room-categories/${roomId}/calendars${qs}`,
    method: 'GET',
    requiresAuth: true,
    errorContext: 'Get Room Category Calendars',
    cache: 'no-store',
  })

  const calendars: RoomCategoryCalendarItem[] =
    res?.data?.calendars ?? res?.calendars ?? []

  return {
    ...res,
    calendars,
  }
}

export const updateRoomCategoryCalendars = async (
  propertyId: number | string,
  roomId: number | string,
  updates: Array<{ date: string; unavailableRooms?: number; priceAdjustment?: number }>
): Promise<void> => {
  await request<void>({
    endpoint: `api/v1/hosts/properties/${propertyId}/room-categories/${roomId}/calendars`,
    method: 'PATCH',
    body: { updates },
    requiresAuth: true,
    errorContext: 'Update Room Category Calendars',
  })
}

// --- Booking Functions ---
export const createBooking = async (
  data: BookingRequestBody
): Promise<Booking> => {
  const payload: BookingRequestBody & { PetProfileIDs?: number[]; petProfileIds?: number[] } = { ...data }
  if (payload.petProfileIds && !payload.PetProfileIDs) {
    payload.PetProfileIDs = payload.petProfileIds
  } else if (payload.PetProfileIDs && !payload.petProfileIds) {
    payload.petProfileIds = payload.PetProfileIDs
  }
  const res = await request<RawApiEnvelope>({
    endpoint: 'api/v1/bookings',
    method: 'POST',
    body: payload,
    requiresAuth: true,
    errorContext: 'Create Booking',
  })
  const booking = unwrapEntity<Booking>(res?.data?.booking ?? res?.data ?? res)
  return booking
}

export const getBookings = async (
  page = 1,
  limit = 10
): Promise<BookingsPaginatedResponse> => {
  const res = await request<RawApiEnvelope>({
    endpoint: `api/v1/bookings/paginate?page=${page}&limit=${limit}`,
    method: 'GET',
    requiresAuth: true,
    errorContext: 'Get Bookings',
    cache: 'no-store',
  })
  const bookings: Booking[] = Array.isArray(res?.data)
    ? res.data
    : Array.isArray(res?.data?.bookings)
    ? res.data.bookings
    : Array.isArray(res?.bookings)
    ? res.bookings
    : []

  const pagination = res?.pagination || {
    page: res?.page || page,
    limit: res?.limit || limit,
    totalRows: res?.totalRows ?? bookings.length,
    totalPages: res?.totalPages ?? (bookings.length > 0 ? 1 : 0),
  }

  return {
    ...res,
    data: bookings,
    totalRows: pagination.totalRows,
    totalPages: pagination.totalPages,
    limit: pagination.limit,
    page: pagination.page,
  }
}

export const getBookingById = async (
  bookingId: string
): Promise<FullBookingDetail> => {
  const res = await request<RawApiEnvelope>({
    endpoint: `api/v1/bookings/${bookingId}`,
    method: 'GET',
    requiresAuth: true,
    errorContext: 'Get Booking By Id',
  })
  const booking = unwrapEntity<FullBookingDetail>(res?.data?.booking ?? res?.data ?? res)
  return booking
}

export const confirmPayment = async (
  bookingId: number,
  slipImage?: File | Blob
): Promise<ApiResponse<FullBookingDetail>> => {
  if (slipImage) {
    const fileToCompress =
      slipImage instanceof File
        ? slipImage
        : new File([slipImage], 'payment-slip.png', {
            type: slipImage.type || 'image/png',
          })
    const compressedSlip = await compressImageToWebP(fileToCompress)
    const formData = new FormData()
    formData.append('slip', compressedSlip, compressedSlip.name)
    const res = await request<ApiResponse<FullBookingDetail>>({
      endpoint: `api/v1/bookings/${bookingId}/confirm-payment`,
      method: 'PATCH',
      body: formData,
      requiresAuth: true,
      errorContext: 'Confirm Payment',
    })
    return res
  }
  const res = await request<ApiResponse<FullBookingDetail>>({
    endpoint: `api/v1/bookings/${bookingId}/confirm-payment`,
    method: 'PATCH',
    requiresAuth: true,
    errorContext: 'Confirm Payment',
  })
  return res
}

export const confirmBookingPayment = confirmPayment

export const cancelBooking = async (
  bookingId: string | number,
  reason?: string
): Promise<ApiResponse<FullBookingDetail>> => {
  const res = await request<ApiResponse<FullBookingDetail>>({
    endpoint: `api/v1/bookings/${bookingId}/cancel`,
    ...(reason?.trim() ? { body: { reason: reason.trim() } } : {}),
    method: 'PATCH',
    requiresAuth: true,
    errorContext: 'Cancel Booking',
  })
  return res
}

export const hostCancelBooking = async (
  bookingId: number,
  reason: string
): Promise<ApiResponse<FullBookingDetail>> => {
  const res = await request<ApiResponse<FullBookingDetail>>({
    endpoint: `api/v1/bookings/${bookingId}/cancel`,
    method: 'PATCH',
    body: { reason: reason?.trim() || '' },
    requiresAuth: true,
    errorContext: 'Host Cancel Booking',
  })
  return res
}

export const hostAcceptBooking = async (
  bookingId: number
): Promise<ApiResponse<HostBookingDetail>> => {
  const res = await request<ApiResponse<HostBookingDetail>>({
    endpoint: `api/v1/hosts/bookings/${bookingId}/accept`,
    method: 'PATCH',
    requiresAuth: true,
    errorContext: 'Host Accept Booking',
  })
  return res
}

export const hostConfirmBooking = async (
  bookingId: number
): Promise<ApiResponse<HostBookingDetail>> => {
  return hostAcceptBooking(bookingId)
}

export const getHostBookings = async (): Promise<BookingsResponse> => {
  const res = await request<RawApiEnvelope>({
    endpoint: `api/v1/hosts/bookings/all`,
    method: 'GET',
    requiresAuth: true,
    errorContext: 'Get Host Bookings',
    cache: 'no-store',
  })
  const bookings = unwrapList<Booking>(res?.data?.bookings, res?.data, res?.bookings)
  return {
    ...res,
    bookings,
    data: { bookings },
  }
}

export const getHostBookingsPaginated = async (
  page = 1,
  limit = 20
): Promise<BookingsPaginatedResponse> => {
  const res = await request<RawApiEnvelope>({
    endpoint: `api/v1/hosts/bookings/paginate?page=${page}&limit=${limit}`,
    method: 'GET',
    requiresAuth: true,
    errorContext: 'Get Host Bookings',
    cache: 'no-store',
  })
  const bookings: Booking[] = Array.isArray(res?.data)
    ? res.data
    : Array.isArray(res?.data?.bookings)
    ? res.data.bookings
    : Array.isArray(res?.bookings)
    ? res.bookings
    : []

  const pagination = res?.pagination || {
    page: res?.page || page,
    limit: res?.limit || limit,
    totalRows: res?.totalRows ?? bookings.length,
    totalPages: res?.totalPages ?? (bookings.length > 0 ? 1 : 0),
  }

  return {
    ...res,
    data: bookings,
    totalRows: pagination.totalRows,
    totalPages: pagination.totalPages,
    limit: pagination.limit,
    page: pagination.page,
  }
}

export const completeBooking = async (bookingId: number): Promise<void> => {
  await request<RawApiEnvelope>({
    endpoint: `api/v1/hosts/bookings/${bookingId}/success`,
    method: 'PATCH',
    requiresAuth: true,
    errorContext: 'Complete Booking',
  })
}

export const getHostBookingById = async (
  bookingId: string
): Promise<HostBookingDetail> => {
  const res = await request<RawApiEnvelope>({
    endpoint: `api/v1/hosts/bookings/${bookingId}`,
    method: 'GET',
    requiresAuth: true,
    errorContext: 'Get Host Booking By Id',
  })
  const booking = unwrapEntity<HostBookingDetail>(res?.data?.booking ?? res?.data ?? res)
  return booking
}

export const getHostPropertyBookings = async (
  propertyId: string,
  page = 1,
  limit = 10
): Promise<BookingsPaginatedResponse> => {
  const res = await request<RawApiEnvelope>({
    endpoint: `api/v1/hosts/properties/${propertyId}/bookings/paginate?page=${page}&limit=${limit}`,
    method: 'GET',
    requiresAuth: true,
    errorContext: 'Get Host Property Bookings',
    cache: 'no-store',
  })
  const bookings: Booking[] = Array.isArray(res?.data)
    ? res.data
    : Array.isArray(res?.data?.bookings)
    ? res.data.bookings
    : Array.isArray(res?.bookings)
    ? res.bookings
    : []

  const pagination = res?.pagination || {
    page: res?.page || page,
    limit: res?.limit || limit,
    totalRows: res?.totalRows ?? bookings.length,
    totalPages: res?.totalPages ?? (bookings.length > 0 ? 1 : 0),
  }

  return {
    ...res,
    data: bookings,
    totalRows: pagination.totalRows,
    totalPages: pagination.totalPages,
    limit: pagination.limit,
    page: pagination.page,
  }
}

// --- Favorite Functions ---
export const getFavoriteFolders = async (): Promise<FavoriteFoldersResponse> => {
  const res = await request<RawApiEnvelope>({
    endpoint: 'api/v1/favorite-folders/all',
    method: 'GET',
    requiresAuth: true,
    errorContext: 'Get Favorite Folders',
    cache: 'no-store',
  })
  const favoriteFolders = unwrapList<import('@/types').FavoriteFolder>(
    res?.data?.favoriteFolders,
    res?.favoriteFolders,
    res?.data
  )
  return {
    ...res,
    favoriteFolders,
  }
}

export const getFavoriteFolderById = async (
  folderId: string | number
): Promise<FavoriteFolderDetail> => {
  const response = await request<RawApiEnvelope>({
    endpoint: `api/v1/favorite-folders/${folderId}`,
    method: 'GET',
    requiresAuth: true,
    errorContext: 'Get Favorite Folder By Id',
    cache: 'no-store',
  })

  const folderData = unwrapEntity<RawApiPayload>(response?.data?.folder ?? response?.data ?? response)
  const rawProperties = unwrapList<Record<string, unknown>>(folderData?.properties)

  // Transform the simplified properties into full Property objects using real data from backend
  const transformedProperties: Property[] = rawProperties.map(
    (favProperty: Record<string, unknown>) => {
      const minPrice = Number(favProperty.minPrice || 0)
      const avgRating = Number(favProperty.avgRating || 0)
      const reviewCount = Number(favProperty.reviewCount || 0)
      const imgs = Array.isArray(favProperty.images) ? favProperty.images : []
      const firstImg = imgs[0] as { filePath?: string } | undefined
      const imagePath =
        (typeof favProperty.firstImage === 'string' && favProperty.firstImage) ||
        firstImg?.filePath ||
        ''

      return {
        id: Number(favProperty.id),
        title: String(favProperty.title || ''),
        province: String(favProperty.province || ''),
        description: String(favProperty.description || ''),
        district: String(favProperty.district || ''),
        country: String(favProperty.country || 'Thailand'),
        latitude: String(favProperty.latitude || '0'),
        longitude: String(favProperty.longitude || '0'),
        zipcode: String(favProperty.zipcode || ''),
        isActive: favProperty.isActive !== undefined ? Boolean(favProperty.isActive) : true,
        isFavorite: true,
        avgRating,
        reviewCount,
        hostId: Number(favProperty.hostId || 0),
        propertyTypeId: Number(favProperty.propertyTypeId || 0),
        createdAt: String(favProperty.createdAt || ''),
        updatedAt: String(favProperty.updatedAt || ''),
        images: imagePath
          ? [
              {
                id: 0,
                filePath: imagePath,
                fileName: '',
                fileContentType: 'image/webp',
                fileExtensionName: 'webp',
                fileSize: 0,
              },
            ]
          : [],
        pets: Array.isArray(favProperty.pets) ? (favProperty.pets as Property['pets']) : [],
        roomCategories:
          minPrice > 0
            ? [
                {
                  id: 0,
                  name: 'Standard',
                  totalRoom: 1,
                  numberOfPets: 1,
                  basePrice: minPrice,
                  propertyId: Number(favProperty.id),
                  isAvailable: true,
                  isCapacityInsufficient: false,
                  isBooked: false,
                  availability: {
                    roomsNeeded: 1,
                    availableRooms: 1,
                    totalPrice: minPrice,
                    dates: [],
                  },
                  pets: (Array.isArray(favProperty.pets) ? favProperty.pets : []) as RoomCategories['pets'],
                } as unknown as RoomCategories,
              ]
            : [],
      } as Property
    }
  )

  const firstPropertyImage =
    String(folderData.firstPropertyImage || '') ||
    (transformedProperties.length > 0 && transformedProperties[0].images.length > 0
      ? transformedProperties[0].images[0].filePath
      : '')

  return {
    ...folderData,
    id: Number(folderData.id ?? folderId),
    name: String(folderData.name || ''),
    propertyCount: transformedProperties.length,
    firstPropertyImage,
    createdAt: String(folderData.createdAt || ''),
    properties: transformedProperties,
  }
}

export const addFavorite = async (data: {
  propertyId: number
  folderId?: number
  folderName?: string
}): Promise<void> => {
  await request<RawApiEnvelope>({
    endpoint: 'api/v1/favorite-folders',
    method: 'POST',
    body: data,
    requiresAuth: true,
    errorContext: 'Add Favorite',
  })
}

export const createFavoriteFolder = async (name: string): Promise<void> => {
  await request<RawApiEnvelope>({
    endpoint: 'api/v1/favorite-folders',
    method: 'POST',
    body: { folderName: name },
    requiresAuth: true,
    errorContext: 'Create Favorite Folder',
  })
}

export const deleteFavoriteFolder = async (folderId: string | number): Promise<void> => {
  await request<RawApiEnvelope>({
    endpoint: `api/v1/favorite-folders/${folderId}`,
    method: 'DELETE',
    requiresAuth: true,
    errorContext: 'Delete Favorite Folder',
  })
}

export const renameFavoriteFolder = async (
  folderId: string | number,
  name: string
): Promise<void> => {
  await request<RawApiEnvelope>({
    endpoint: `api/v1/favorite-folders/${folderId}`,
    method: 'PUT',
    body: { name },
    requiresAuth: true,
    errorContext: 'Rename Favorite Folder',
  })
}

export const deleteFavoriteProperty = async (propertyId: number): Promise<void> => {
  await request<RawApiEnvelope>({
    endpoint: `api/v1/favorite-properties/${propertyId}`,
    method: 'DELETE',
    requiresAuth: true,
    errorContext: 'Delete Favorite Property',
  })
}

// --- Review Functions ---
export const submitReview = async (
  bookingId: string | number,
  data: { rating: number; comment: string; images?: File[] }
): Promise<void> => {
  const formData = new FormData()
  formData.append('rating', String(data.rating))
  formData.append('comment', data.comment)
  if (data.images && data.images.length > 0) {
    const compressedImages = await compressImagesToWebP(data.images)
    compressedImages.forEach((img) => formData.append('images', img))
  }
  await request<RawApiEnvelope>({
    endpoint: `api/v1/bookings/${bookingId}/review`,
    method: 'POST',
    body: formData,
    requiresAuth: true,
    errorContext: 'Submit Review',
  })
}

export const submitBookingReview = submitReview

export const replyToBookingReview = async (
  bookingId: string | number,
  reply: string
): Promise<{ hostReply?: string; hostRepliedAt?: string } | undefined> => {
  const res = await request<RawApiEnvelope>({
    endpoint: `api/v1/hosts/bookings/${bookingId}/review-reply`,
    method: 'POST',
    body: { hostReply: reply },
    requiresAuth: true,
    errorContext: 'Reply to Booking Review',
  })
  return unwrapEntity<{ hostReply?: string; hostRepliedAt?: string } | undefined>(res?.data ?? res)
}

// --- Notification Functions ---
export const getNotifications = async (): Promise<NotificationsResponse> => {
  const res = await request<RawApiEnvelope>({
    endpoint: 'api/v1/notifications',
    method: 'GET',
    requiresAuth: true,
    errorContext: 'Get Notifications',
  })
  const notifs = unwrapList<import('@/types').ServerNotification>(
    res?.data?.notifications,
    res?.notifications,
    res?.data,
    res
  )
  return { notifications: notifs }
}

export const markNotificationAsRead = (id: number | string): Promise<void> => {
  return request<void>({
    endpoint: `api/v1/notifications/${id}/read`,
    method: 'PATCH',
    requiresAuth: true,
    errorContext: 'Mark Notification Read',
  })
}

export const markAllNotificationsAsRead = (): Promise<void> => {
  return request<void>({
    endpoint: 'api/v1/notifications/read-all',
    method: 'PATCH',
    requiresAuth: true,
    errorContext: 'Mark All Notifications Read',
  })
}

export const deleteAllNotifications = (): Promise<void> => {
  return request<void>({
    endpoint: 'api/v1/notifications',
    method: 'DELETE',
    requiresAuth: true,
    errorContext: 'Delete All Notifications',
  })
}

export const deleteNotificationById = (id: string): Promise<void> => {
  return request<void>({
    endpoint: `api/v1/notifications/${id}`,
    method: 'DELETE',
    requiresAuth: true,
    errorContext: 'Delete Notification',
  })
}

export const moveFavorite = async (data: {
  propertyId: number
  folderId?: number
  folderName?: string
}): Promise<void> => {
  await deleteFavoriteProperty(data.propertyId)
  await addFavorite(data)
}

// --- Report Functions ---
export const getReportCategories = async (type: string): Promise<ReportCategoriesResponse> => {
  const res = await request<RawApiEnvelope>({
    endpoint: `api/v1/report-categories?type=${type}`,
    method: 'GET',
    requiresAuth: true,
    errorContext: 'Get Report Categories',
  })
  const reportCategories = unwrapList<import('@/types').ReportCategory>(
    res?.data?.reportCategories,
    res?.reportCategories
  )
  return {
    ...res,
    reportCategories,
    data: { reportCategories },
  }
}

export const submitPropertyReport = async (
  propertyId: number,
  reportCategoryId: number,
  description: string,
  images?: File[]
): Promise<void> => {
  const formData = new FormData()
  formData.append('propertyId', String(propertyId))
  formData.append('reportCategoryId', String(reportCategoryId))
  formData.append('description', description)
  if (images && images.length > 0) {
    const compressedImages = await compressImagesToWebP(images)
    compressedImages.forEach((img) => formData.append('images', img))
  }
  return request<void>({
    endpoint: 'api/v1/reports/property',
    method: 'POST',
    body: formData,
    requiresAuth: true,
    errorContext: 'Submit Property Report',
  })
}

export const reportProperty = submitPropertyReport

export const submitReviewReport = async (
  bookingId: number,
  reportCategoryId: number,
  description: string,
  images?: File[]
): Promise<void> => {
  const formData = new FormData()
  formData.append('bookingId', String(bookingId))
  formData.append('reportCategoryId', String(reportCategoryId))
  formData.append('description', description)
  if (images && images.length > 0) {
    const compressedImages = await compressImagesToWebP(images)
    compressedImages.forEach((img) => formData.append('images', img))
  }
  return request<void>({
    endpoint: 'api/v1/reports/review',
    method: 'POST',
    body: formData,
    requiresAuth: true,
    errorContext: 'Submit Review Report',
  })
}

export const reportReview = submitReviewReport

export const submitUnbanPropertyRequest = async (
  reportCategoryId: number,
  description: string,
  propertyId?: number,
  images?: File[]
): Promise<void> => {
  const formData = new FormData()
  formData.append('reportCategoryId', String(reportCategoryId))
  formData.append('description', description)
  if (propertyId) formData.append('propertyId', String(propertyId))
  if (images && images.length > 0) {
    const compressedImages = await compressImagesToWebP(images)
    compressedImages.forEach((img) => formData.append('images', img))
  }
  return request<void>({
    endpoint: 'api/v1/reports/unban-property',
    method: 'POST',
    body: formData,
    requiresAuth: true,
    errorContext: 'Submit Unban Property Request',
  })
}

export const requestUnbanProperty = submitUnbanPropertyRequest

// --- Admin: Dashboard ---
export interface AdminDashboardData {
  pendingReports: { total: number; thisMonth: number }
  totalUsers: { total: number; thisMonth: number }
  activeProperties: { total: number; thisMonth: number }
  pendingVerifications: { total: number; thisMonth: number }
  bannedHosts: { total: number; thisMonth: number }
}

export const getAdminDashboard = async (): Promise<AdminDashboardData> => {
  const res = await request<RawApiEnvelope>({
    endpoint: 'api/v1/admin/dashboard',
    method: 'GET',
    requiresAuth: true,
    errorContext: 'Admin Dashboard',
  })
  return unwrapEntity<AdminDashboardData>(res?.data ?? res)
}

// --- Reporter: Report Functions ---
export const getMyReports = async (params?: {
  page?: number
  limit?: number
}): Promise<import('@/types/report').ReporterReportsResponse> => {
  const query = new URLSearchParams()
  if (params?.page) query.set('page', String(params.page))
  if (params?.limit) query.set('limit', String(params.limit))
  const res = await request<RawApiEnvelope>({
    endpoint: `api/v1/reports/me/paginate?${query}`,
    method: 'GET',
    requiresAuth: true,
    errorContext: 'Get My Reports',
  })
  const rows = unwrapList<import('@/types/report').ReporterReportSummary>(
    res?.data,
    res?.reports,
    res?.data?.reports
  )
  const pagination: Partial<NonNullable<RawApiPayload['pagination']>> = res?.pagination || {}
  return {
    data: rows,
    totalRows: pagination.totalRows ?? res?.totalRows ?? rows.length,
    totalPages: pagination.totalPages ?? res?.totalPages ?? (rows.length > 0 ? 1 : 0),
    page: pagination.page ?? res?.page ?? params?.page ?? 1,
    limit: pagination.limit ?? res?.limit ?? params?.limit ?? 10,
    orderBy: res?.orderBy ?? 'createdAt',
    sort: res?.sort ?? 'desc',
    attributes: {
      ...(res?.attributes ?? {}),
      type: typeof res?.attributes?.type === 'string' ? res.attributes.type : 'all',
    },
  }
}

export const getMyReportById = async (
  id: number
): Promise<import('@/types/report').ReporterReportDetail> => {
  const res = await request<RawApiEnvelope>({
    endpoint: `api/v1/reports/me/${id}`,
    method: 'GET',
    requiresAuth: true,
    errorContext: 'Get Report Detail',
  })
  return unwrapEntity<import('@/types/report').ReporterReportDetail>(
    res?.data?.report ?? res?.data ?? res?.report ?? res
  )
}

// --- Admin: Report Functions ---
export const getAdminReports = async (params?: {
  type?: string
  status?: string
  page?: number
  limit?: number
  orderBy?: string
  sort?: string
}): Promise<AdminReportsResponse> => {
  const query = new URLSearchParams()
  if (params?.type) query.set('type', params.type)
  if (params?.status) query.set('status', params.status)
  if (params?.page) query.set('page', String(params.page))
  if (params?.limit) query.set('limit', String(params.limit))
  if (params?.orderBy) query.set('orderBy', params.orderBy)
  if (params?.sort) query.set('sort', params.sort)
  const res = await request<RawApiEnvelope>({
    endpoint: `api/v1/admin/reports/paginate?${query}`,
    requiresAuth: true,
    errorContext: 'Admin Reports',
  })
  const rows = unwrapList<import('@/types/adminReport').AdminReportSummary>(
    res?.data,
    res?.reports,
    res?.data?.reports
  )
  const pagination: Partial<NonNullable<RawApiPayload['pagination']>> = res?.pagination || {}
  return {
    data: rows,
    totalRows: pagination.totalRows ?? res?.totalRows ?? rows.length,
    totalPages: pagination.totalPages ?? res?.totalPages ?? (rows.length > 0 ? 1 : 0),
    page: pagination.page ?? res?.page ?? params?.page ?? 1,
    limit: pagination.limit ?? res?.limit ?? params?.limit ?? 10,
    orderBy: res?.orderBy ?? params?.orderBy ?? 'createdAt',
    sort: res?.sort ?? params?.sort ?? 'desc',
    attributes: {
      ...(res?.attributes ?? {}),
      type: typeof res?.attributes?.type === 'string' ? res.attributes.type : (params?.type ?? 'all'),
      status: typeof res?.attributes?.status === 'string' ? res.attributes.status : (params?.status ?? 'all'),
      pendingCount: res?.attributes?.pendingCount,
    },
  }
}

export const getAdminReportById = async (id: number): Promise<AdminReportDetail> => {
  const res = await request<RawApiEnvelope>({
    endpoint: `api/v1/admin/reports/${id}`,
    requiresAuth: true,
    errorContext: 'Admin Report Detail',
  })
  return unwrapEntity<AdminReportDetail>(res?.data?.report ?? res?.data ?? res?.report ?? res)
}

export const takeReportAction = (
  id: number,
  action: ReportAction,
  adminNote?: string
): Promise<void> => {
  return request<void>({
    endpoint: `api/v1/admin/reports/${id}/action`,
    method: 'PATCH',
    body: { action, ...(adminNote ? { adminNote } : {}) },
    requiresAuth: true,
    errorContext: 'Take Report Action',
  })
}

// --- Admin: Verification Functions ---
export const getAdminVerifications = async (params?: {
  status?: string
  page?: number
  limit?: number
  orderBy?: string
  sort?: 'asc' | 'desc'
}): Promise<AdminVerificationsResponse> => {
  const query = new URLSearchParams()
  if (params?.status) query.set('status', params.status)
  if (params?.page) query.set('page', String(params.page))
  if (params?.limit) query.set('limit', String(params.limit))
  if (params?.orderBy) query.set('orderBy', params.orderBy)
  if (params?.sort) query.set('sort', params.sort)
  const res = await request<RawApiEnvelope>({
    endpoint: `api/v1/admin/user-verifications/paginate?${query}`,
    requiresAuth: true,
    errorContext: 'Admin Verifications',
  })
  const rows = unwrapList<import('@/types/adminVerification').AdminVerificationSummary>(
    res?.data,
    res?.verifications,
    res?.data?.verifications
  )
  const pagination: Partial<NonNullable<RawApiPayload['pagination']>> = res?.pagination || {}
  return {
    data: rows,
    totalRows: pagination.totalRows ?? res?.totalRows ?? rows.length,
    totalPages: pagination.totalPages ?? res?.totalPages ?? (rows.length > 0 ? 1 : 0),
    page: pagination.page ?? res?.page ?? params?.page ?? 1,
    limit: pagination.limit ?? res?.limit ?? params?.limit ?? 10,
    attributes: {
      ...(res?.attributes ?? {}),
      status: typeof res?.attributes?.status === 'string' ? res.attributes.status : (params?.status ?? 'all'),
      pendingCount: res?.attributes?.pendingCount,
      approvedCount: res?.attributes?.approvedCount,
      rejectedCount: res?.attributes?.rejectedCount,
    },
  }
}

export const getAdminActionLogs = async (params?: {
  page?: number
  limit?: number
  action?: string
}): Promise<AdminActionLogsResponse> => {
  const query = new URLSearchParams()
  if (params?.page) query.set('page', String(params.page))
  if (params?.limit) query.set('limit', String(params.limit))
  if (params?.action) query.set('action', params.action)
  const res = await request<RawApiEnvelope>({
    endpoint: `api/v1/admin/action-logs/paginate?${query}`,
    requiresAuth: true,
    errorContext: 'Admin Action Logs',
  })
  const rows = unwrapList<import('@/types/adminActionLog').AdminActionLog>(
    res?.data,
    res?.actionLogs,
    res?.data?.actionLogs
  )
  const pagination: Partial<NonNullable<RawApiPayload['pagination']>> = res?.pagination || {}
  return {
    data: rows,
    totalRows: pagination.totalRows ?? res?.totalRows ?? rows.length,
    totalPages: pagination.totalPages ?? res?.totalPages ?? (rows.length > 0 ? 1 : 0),
    page: pagination.page ?? res?.page ?? params?.page ?? 1,
    limit: pagination.limit ?? res?.limit ?? params?.limit ?? 10,
    orderBy: res?.orderBy ?? 'createdAt',
    sort: res?.sort ?? 'desc',
  }
}

export const getAdminVerificationById = async (
  id: number
): Promise<{ code: string; message: string; verification: AdminVerificationDetail }> => {
  const res = await request<RawApiEnvelope>({
    endpoint: `api/v1/admin/user-verifications/${id}`,
    requiresAuth: true,
    errorContext: 'Admin Verification Detail',
  })
  const verification = unwrapEntity<AdminVerificationDetail>(
    res?.data?.verification ?? res?.verification ?? res?.data ?? res
  )
  return {
    code: res?.code ?? 'S-0000',
    message: res?.message ?? 'Success',
    verification,
  }
}

export const approveVerification = (id: number): Promise<void> => {
  return request<void>({
    endpoint: `api/v1/admin/user-verifications/${id}/approve`,
    method: 'PATCH',
    requiresAuth: true,
    errorContext: 'Approve Verification',
  })
}

export const rejectVerification = (id: number, rejectDescription: string): Promise<void> => {
  return request<void>({
    endpoint: `api/v1/admin/user-verifications/${id}/reject`,
    method: 'PATCH',
    body: { rejectDescription },
    requiresAuth: true,
    errorContext: 'Reject Verification',
  })
}

// --- Admin ML Inspector Functions ---
export const getAdminMlStatus = async (): Promise<MlStatusResponse> => {
  const res = await request<RawApiEnvelope>({
    endpoint: 'api/v1/admin/ml/status',
    method: 'GET',
    requiresAuth: true,
    errorContext: 'Get Admin ML Status',
    cache: 'no-store',
  })
  return unwrapEntity<MlStatusResponse>(res?.data ?? res)
}

export const refreshAdminMlCache = async (): Promise<MlRefreshResponse> => {
  const res = await request<RawApiEnvelope>({
    endpoint: 'api/v1/admin/ml/refresh',
    method: 'POST',
    requiresAuth: true,
    errorContext: 'Refresh Admin ML Cache',
  })
  return unwrapEntity<MlRefreshResponse>(res?.data ?? res)
}

export interface AdminMlInspectParams {
  mode: 'user' | 'cold-start' | 'similar'
  asUserId?: number
  propertyId?: number
  limit?: number
  lat?: number | null
  lng?: number | null
}

export interface AdminMlInspectResponse {
  data: Property[]
  meta?: RecommendationMeta
  pagination?: PaginationInfo
}

export const getAdminMlInspect = async (
  params: AdminMlInspectParams
): Promise<AdminMlInspectResponse> => {
  const limit = Math.min(50, Math.max(1, params.limit ?? 12))
  const hasValidCoords =
    typeof params.lat === 'number' &&
    Number.isFinite(params.lat) &&
    typeof params.lng === 'number' &&
    Number.isFinite(params.lng)
  let endpoint: string

  if (params.mode === 'similar') {
    if (!params.propertyId || params.propertyId <= 0) {
      throw new Error('propertyId is required for similar inspection mode')
    }
    endpoint = `api/v1/properties/recommend/property/${params.propertyId}?debug=true&limit=${limit}`
  } else if (params.mode === 'user') {
    const query = new URLSearchParams({
      debug: 'true',
      limit: String(limit),
    })
    if (params.asUserId && params.asUserId > 0) {
      query.set('asUserId', String(params.asUserId))
    }
    if (hasValidCoords) {
      query.set('lat', String(params.lat))
      query.set('lng', String(params.lng))
    }
    endpoint = `api/v1/properties/recommend?${query.toString()}`
  } else {
    const query = new URLSearchParams({
      debug: 'true',
      asUserId: 'guest',
      limit: String(limit),
    })
    if (hasValidCoords) {
      query.set('lat', String(params.lat))
      query.set('lng', String(params.lng))
    }
    endpoint = `api/v1/properties/recommend?${query.toString()}`
  }

  const res = await request<RawApiEnvelope>({
    endpoint,
    method: 'GET',
    requiresAuth: true,
    errorContext: 'Inspect Admin ML Recommendations',
    cache: 'no-store',
  })

  const data: Property[] = Array.isArray(res?.data)
    ? res.data
    : Array.isArray(res?.data?.properties)
    ? res.data.properties
    : Array.isArray(res?.properties)
    ? res.properties
    : []

  return {
    data,
    meta: res?.meta,
    pagination: res?.pagination,
  }
}

export const searchAdminMlUsers = async (
  q: string,
  limit = 10
): Promise<MlSampleUser[]> => {
  const query = new URLSearchParams({
    q: q.trim(),
    limit: String(Math.min(50, Math.max(1, limit))),
  })
  const res = await request<RawApiEnvelope>({
    endpoint: `api/v1/admin/ml/users/search?${query.toString()}`,
    method: 'GET',
    requiresAuth: true,
    errorContext: 'Search Admin ML Users',
    cache: 'no-store',
  })
  if (Array.isArray(res?.data)) return res.data as MlSampleUser[]
  if (Array.isArray(res?.data?.users)) return res.data.users as MlSampleUser[]
  if (Array.isArray(res?.users)) return res.users as MlSampleUser[]
  return []
}

export const searchAdminMlProperties = async (
  q: string,
  limit = 10
): Promise<MlSampleProperty[]> => {
  const query = new URLSearchParams({
    q: q.trim(),
    limit: String(Math.min(50, Math.max(1, limit))),
  })
  const res = await request<RawApiEnvelope>({
    endpoint: `api/v1/admin/ml/properties/search?${query.toString()}`,
    method: 'GET',
    requiresAuth: true,
    errorContext: 'Search Admin ML Properties',
    cache: 'no-store',
  })
  if (Array.isArray(res?.data)) return res.data as MlSampleProperty[]
  if (Array.isArray(res?.data?.properties))
    return res.data.properties as MlSampleProperty[]
  if (Array.isArray(res?.properties)) return res.properties as MlSampleProperty[]
  return []
}

// --- Locations (77 Thai Provinces) ---
import { THAI_PROVINCES } from './thaiProvinces'

export interface ProvinceOption {
  id: number
  code: string
  nameEn: string
  nameTh: string
  propertyCount: number
}

function getThaiProvincesFallback(q?: string): ProvinceOption[] {
  const term = q?.trim().toLowerCase()
  if (!term) return THAI_PROVINCES
  return THAI_PROVINCES.filter(
    (p) =>
      p.nameEn.toLowerCase().includes(term) ||
      p.nameTh.toLowerCase().includes(term)
  )
}

export const getProvinces = async (q?: string): Promise<ProvinceOption[]> => {
  const trimmed = q?.trim()
  const endpoint = trimmed
    ? `api/v1/locations/provinces?${new URLSearchParams({ q: trimmed }).toString()}`
    : 'api/v1/locations/provinces'

  try {
    const res = await request<RawApiEnvelope>({
      endpoint,
      method: 'GET',
      errorContext: 'Get Provinces',
    })
    const rows = unwrapList<Record<string, unknown>>(res?.data, res?.provinces, res)

    if (rows.length > 0) {
      return rows.map((row, idx) => ({
        id: Number(row.id ?? row.code ?? idx + 1),
        code: String(row.code ?? row.id ?? idx + 1),
        nameEn: String(row.nameEn ?? row.name_en ?? ''),
        nameTh: String(row.nameTh ?? row.name_th ?? ''),
        propertyCount: Number(row.propertyCount ?? row.property_count ?? 0),
      }))
    }
  } catch {
    // Graceful client-side fallback to browser-safe 77 Thai provinces dataset
  }

  return getThaiProvincesFallback(trimmed)
}
