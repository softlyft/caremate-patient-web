import { useEffect, useState } from 'react'
import {
  appConfig,
  clearSession,
  commitAuthorization,
  EHR_SCOPES,
  finishAuthorization,
  patientLabel,
  prepareAuthorization,
  readOwnPatient,
  readSession,
  STANDALONE_SCOPES,
  type FhirPatient,
  type PatientSession,
} from './smart'

export default function App() {
  const path = window.location.pathname
  if (path === '/launch') {
    return <LaunchPage />
  }
  if (path === '/redirect') {
    return <RedirectPage />
  }
  return <HomePage />
}

function HomePage() {
  const [session] = useState<PatientSession | undefined>(() => readSession())
  const [patient, setPatient] = useState<FhirPatient | undefined>()
  const [error, setError] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const clientReady = Boolean(appConfig().clientId)

  useEffect(() => {
    if (!session) {
      return
    }
    let active = true
    void readOwnPatient(session)
      .then((record) => {
        if (active) {
          setPatient(record)
        }
      })
      .catch((reason: unknown) => {
        if (active) {
          setError(reason instanceof Error ? reason.message : 'The chart could not be opened.')
        }
      })
    return () => {
      active = false
    }
  }, [session])

  const signIn = (): void => {
    setBusy(true)
    setError(undefined)
    void prepareAuthorization({ fhirBase: appConfig().fhirBase, scopes: STANDALONE_SCOPES })
      .then(({ pending, url }) => commitAuthorization(pending, url))
      .catch((reason: unknown) => {
        setBusy(false)
        setError(reason instanceof Error ? reason.message : 'Sign-in could not start.')
      })
  }

  return (
    <main className={patient ? 'chart' : undefined}>
      <p className="eyebrow">CareMate</p>
      <h1>{patient ? patientLabel(patient) : 'Your health record'}</h1>
      {session && patient ? (
        <>
          <p>This is the Patient resource returned for your sign-in.</p>
          <PatientDetails patient={patient} />
          <h2>FHIR Patient</h2>
          <pre className="fhir">{JSON.stringify(patient, null, 2)}</pre>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              clearSession()
              window.location.assign('/')
            }}
          >
            Sign out
          </button>
        </>
      ) : session && !error ? (
        <p>Opening your chart…</p>
      ) : (
        <>
          <p>Sign in with the email and password from your hospital. You will be asked to approve access to your own chart.</p>
          <button type="button" onClick={signIn} disabled={!clientReady || busy}>
            {busy ? 'Opening sign-in…' : 'Sign in'}
          </button>
        </>
      )}
      {error && <p className="error">{error}</p>}
      {session && error && (
        <button
          type="button"
          className="secondary"
          onClick={() => {
            clearSession()
            window.location.assign('/')
          }}
        >
          Sign out
        </button>
      )}
    </main>
  )
}

function PatientDetails({ patient }: { patient: FhirPatient }) {
  const rows = [
    ['Record', patient.id ? `Patient/${patient.id}` : undefined],
    ['Birth date', patient.birthDate],
    ['Gender', patient.gender],
    ['Contact', patient.telecom?.map((item) => item.value).filter(Boolean).join(', ')],
    ['Address', formatAddress(patient)],
    ['Identifier', patient.identifier?.map((item) => item.value).filter(Boolean).join(', ')],
  ].filter((row): row is [string, string] => Boolean(row[1]))

  if (rows.length === 0) {
    return null
  }

  return (
    <dl>
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function formatAddress(patient: FhirPatient): string | undefined {
  const address = patient.address?.[0]
  if (!address) {
    return undefined
  }
  const parts = [...(address.line ?? []), address.city, address.state, address.postalCode, address.country].filter(Boolean)
  return parts.length > 0 ? parts.join(', ') : undefined
}

function LaunchPage() {
  const [error, setError] = useState<string | undefined>()

  useEffect(() => {
    const query = new URLSearchParams(window.location.search)
    const iss = query.get('iss')
    const launch = query.get('launch')
    if (!iss || !launch) {
      setError('Open this page from the Apps tab on your chart.')
      return
    }
    let active = true
    void prepareAuthorization({ fhirBase: iss, launch, scopes: EHR_SCOPES })
      .then(({ pending, url }) => {
        if (active) {
          commitAuthorization(pending, url)
        }
      })
      .catch((reason: unknown) => {
        if (active) {
          setError(reason instanceof Error ? reason.message : 'The hospital launch could not start.')
        }
      })
    return () => {
      active = false
    }
  }, [])

  return (
    <main>
      <p className="eyebrow">CareMate</p>
      <h1>Opening your record</h1>
      <p>{error ?? 'Taking you to the hospital sign-in.'}</p>
    </main>
  )
}

function RedirectPage() {
  const [error, setError] = useState<string | undefined>()

  useEffect(() => {
    let active = true
    void finishAuthorization(new URLSearchParams(window.location.search))
      .then(() => {
        if (active) {
          window.location.replace('/')
        }
      })
      .catch((reason: unknown) => {
        if (active) {
          setError(reason instanceof Error ? reason.message : 'Sign-in could not be completed.')
        }
      })
    return () => {
      active = false
    }
  }, [])

  return (
    <main>
      <p className="eyebrow">CareMate</p>
      <h1>{error ? 'Sign-in stopped' : 'Signing you in'}</h1>
      <p>{error ?? 'Checking the approval from the hospital.'}</p>
    </main>
  )
}
