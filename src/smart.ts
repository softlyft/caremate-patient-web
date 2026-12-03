const PENDING_KEY = 'caremate-patient.pending'
const SESSION_KEY = 'caremate-patient.session'

const exchanges = new Map<string, Promise<PatientSession>>()

export const STANDALONE_SCOPES = 'launch/patient openid fhirUser patient/*.rs'
export const EHR_SCOPES = 'launch openid fhirUser patient/*.rs'

export interface PendingAuth {
  state: string
  verifier: string
  fhirBase: string
  tokenEndpoint: string
}

export interface PatientSession {
  accessToken: string
  patientId?: string
  scope?: string
  fhirBase: string
}

export interface FhirPatient {
  resourceType: 'Patient'
  id?: string
  name?: { given?: string[]; family?: string; text?: string }[]
  birthDate?: string
  gender?: string
  telecom?: { system?: string; value?: string }[]
  address?: { line?: string[]; city?: string; state?: string; postalCode?: string; country?: string }[]
  identifier?: { system?: string; value?: string }[]
}

interface SmartConfiguration {
  authorization_endpoint: string
  token_endpoint: string
}

interface TokenResponse {
  access_token?: string
  scope?: string
  patient?: string
  id_token?: string
  error?: string
  error_description?: string
}

interface PatientBundle {
  entry?: { resource?: FhirPatient }[]
}

export function appConfig(): { clientId: string; fhirBase: string; redirectUri: string } {
  const base = (import.meta.env.VITE_MEDPLUM_BASE_URL || 'http://localhost:8103/').replace(/\/?$/, '/')
  return {
    clientId: import.meta.env.VITE_MEDPLUM_CLIENT_ID || '',
    fhirBase: `${base}fhir/R4`,
    redirectUri: import.meta.env.VITE_REDIRECT_URI || 'http://localhost:3002/redirect',
  }
}

export function patientLabel(patient: FhirPatient): string {
  const name = patient.name?.[0]
  const label = [...(name?.given ?? []), name?.family].filter(Boolean).join(' ')
  return label || name?.text || 'Your record'
}

export function readSession(): PatientSession | undefined {
  const raw = sessionStorage.getItem(SESSION_KEY)
  if (!raw) {
    return undefined
  }
  return JSON.parse(raw) as PatientSession
}

export function clearSession(): void {
  sessionStorage.removeItem(SESSION_KEY)
}

export async function prepareAuthorization(options: {
  fhirBase: string
  launch?: string
  scopes: string
}): Promise<{ pending: PendingAuth; url: string }> {
  const { clientId, redirectUri } = appConfig()
  if (!clientId) {
    throw new Error('Set VITE_MEDPLUM_CLIENT_ID to the CareMate Patient client id.')
  }

  const smart = await readSmartConfiguration(options.fhirBase)
  const verifier = randomUrlSafe(32)
  const challenge = await sha256Url(verifier)
  const state = randomUrlSafe(16)
  const pending: PendingAuth = {
    state,
    verifier,
    fhirBase: options.fhirBase,
    tokenEndpoint: smart.token_endpoint,
  }

  const url = new URL(smart.authorization_endpoint)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('client_id', clientId)
  url.searchParams.set('redirect_uri', redirectUri)
  url.searchParams.set('scope', options.scopes)
  url.searchParams.set('state', state)
  url.searchParams.set('aud', options.fhirBase)
  url.searchParams.set('code_challenge', challenge)
  url.searchParams.set('code_challenge_method', 'S256')
  url.searchParams.set('prompt', 'login')
  if (options.launch) {
    url.searchParams.set('launch', options.launch)
  }
  return { pending, url: url.toString() }
}

export function commitAuthorization(pending: PendingAuth, url: string): void {
  sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending))
  window.location.assign(url)
}

export async function finishAuthorization(query: URLSearchParams): Promise<PatientSession> {
  const error = query.get('error')
  if (error) {
    throw new Error(query.get('error_description') || error)
  }

  const code = query.get('code')
  const state = query.get('state')
  if (!code || !state) {
    throw new Error('The sign-in response did not include a code.')
  }
  const inFlight = exchanges.get(code)
  if (inFlight) {
    return inFlight
  }

  const pending = readPending()
  if (!pending || pending.state !== state) {
    throw new Error('The sign-in response did not match this browser.')
  }

  const exchange = exchangeCode(pending, code)
  exchanges.set(code, exchange)
  return exchange
}

async function exchangeCode(pending: PendingAuth, code: string): Promise<PatientSession> {
  const { clientId, redirectUri } = appConfig()
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
    client_id: clientId,
    code_verifier: pending.verifier,
  })
  const response = await fetch(pending.tokenEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  })
  const token = (await response.json()) as TokenResponse
  if (!response.ok || !token.access_token) {
    throw new Error(token.error_description || token.error || 'The hospital record did not issue a token.')
  }

  const session: PatientSession = {
    accessToken: token.access_token,
    patientId: patientIdFromToken(token),
    scope: token.scope,
    fhirBase: pending.fhirBase,
  }
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(session))
  sessionStorage.removeItem(PENDING_KEY)
  return session
}

export async function readOwnPatient(session: PatientSession): Promise<FhirPatient> {
  const headers = {
    Authorization: `Bearer ${session.accessToken}`,
    Accept: 'application/fhir+json',
  }
  if (session.patientId) {
    const patient = await readPatient(session, `Patient/${session.patientId}`, headers)
    return patient
  }

  const bundle = await readJson<PatientBundle>(session, 'Patient?_count=1', headers)
  const patient = bundle.entry?.find((entry) => entry.resource?.resourceType === 'Patient')?.resource
  if (!patient?.id) {
    throw new Error('The sign-in did not include a patient chart.')
  }
  rememberPatient(session, patient.id)
  return patient
}

function patientIdFromToken(token: TokenResponse): string | undefined {
  return barePatientId(token.patient) ?? barePatientId(fhirUser(token.id_token))
}

function barePatientId(value: string | undefined): string | undefined {
  if (!value) {
    return undefined
  }
  if (value.startsWith('Patient/')) {
    return value.slice('Patient/'.length) || undefined
  }
  if (value.includes('/')) {
    return undefined
  }
  return value
}

function fhirUser(idToken: string | undefined): string | undefined {
  const payload = idToken?.split('.')[1]
  if (!payload) {
    return undefined
  }
  try {
    const claims = JSON.parse(base64UrlDecode(payload)) as { fhirUser?: unknown }
    return typeof claims.fhirUser === 'string' ? claims.fhirUser : undefined
  } catch {
    return undefined
  }
}

function rememberPatient(session: PatientSession, patientId: string): void {
  session.patientId = patientId
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(session))
}

async function readPatient(
  session: PatientSession,
  path: string,
  headers: Record<string, string>,
): Promise<FhirPatient> {
  const patient = await readJson<FhirPatient>(session, path, headers)
  if (patient.resourceType !== 'Patient') {
    throw new Error('The chart could not be opened.')
  }
  if (patient.id) {
    rememberPatient(session, patient.id)
  }
  return patient
}

async function readJson<T>(session: PatientSession, path: string, headers: Record<string, string>): Promise<T> {
  const response = await fetch(`${session.fhirBase.replace(/\/$/, '')}/${path}`, { headers })
  if (response.status === 401) {
    clearSession()
    throw new Error('The sign-in expired.')
  }
  if (!response.ok) {
    throw new Error('The chart could not be opened.')
  }
  return (await response.json()) as T
}

function base64UrlDecode(value: string): string {
  const padded = value.replaceAll('-', '+').replaceAll('_', '/').padEnd(Math.ceil(value.length / 4) * 4, '=')
  return atob(padded)
}

async function readSmartConfiguration(fhirBase: string): Promise<SmartConfiguration> {
  const response = await fetch(`${fhirBase.replace(/\/$/, '')}/.well-known/smart-configuration`)
  if (!response.ok) {
    throw new Error('The hospital record did not publish its sign-in configuration.')
  }
  return (await response.json()) as SmartConfiguration
}

function readPending(): PendingAuth | undefined {
  const raw = sessionStorage.getItem(PENDING_KEY)
  if (!raw) {
    return undefined
  }
  return JSON.parse(raw) as PendingAuth
}

function randomUrlSafe(bytes: number): string {
  const values = new Uint8Array(bytes)
  crypto.getRandomValues(values)
  return base64Url(values)
}

async function sha256Url(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return base64Url(new Uint8Array(digest))
}

function base64Url(bytes: Uint8Array): string {
  let text = ''
  for (const byte of bytes) {
    text += String.fromCharCode(byte)
  }
  return btoa(text).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}
