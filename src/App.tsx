import { useEffect, useState } from 'react'
import { readChart, visitView, type FhirEncounter, type PatientChart, type VisitView } from './chart'
import {
  appConfig,
  clearSession,
  commitAuthorization,
  EHR_SCOPES,
  finishAuthorization,
  patientLabel,
  prepareAuthorization,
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
  const [chart, setChart] = useState<PatientChart | undefined>()
  const [encounterId, setEncounterId] = useState<string | undefined>()
  const [error, setError] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const clientReady = Boolean(appConfig().clientId)
  const patient = chart?.patient
  const selected =
    chart?.encounters.find((encounter) => encounter.id === encounterId) ?? chart?.encounters[0]
  const visit = chart && selected ? visitView(chart, selected) : undefined

  useEffect(() => {
    if (!session) {
      return
    }
    let active = true
    void readChart(session)
      .then((record) => {
        if (active) {
          setChart(record)
          setEncounterId(record.encounters[0]?.id)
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
      {session && chart && patient ? (
        <>
          <p>Your chart, including the visits recorded at the hospital.</p>
          <PatientDetails patient={patient} />
          <h2>Visits</h2>
          {chart.encounters.length === 0 ? (
            <p className="muted">No visits on this chart yet.</p>
          ) : (
            <>
              <div className="visits">
                {chart.encounters.map((encounter) => (
                  <EncounterChoice
                    key={encounter.id}
                    chart={chart}
                    encounter={encounter}
                    pressed={encounter.id === selected?.id}
                    onSelect={() => setEncounterId(encounter.id)}
                  />
                ))}
              </div>
              {visit && <VisitDetails visit={visit} />}
            </>
          )}
          <details>
            <summary>FHIR resources</summary>
            <pre className="fhir">{JSON.stringify(chart, null, 2)}</pre>
          </details>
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

function EncounterChoice({
  chart,
  encounter,
  pressed,
  onSelect,
}: {
  chart: PatientChart
  encounter: FhirEncounter
  pressed: boolean
  onSelect: () => void
}) {
  const visit = visitView(chart, encounter)
  return (
    <button type="button" className="visit" aria-pressed={pressed} onClick={onSelect}>
      <strong>{visit.workflow}</strong>
      <span>{visit.reason || 'Visit'}</span>
      <small>
        {visit.when} · {visit.status}
      </small>
    </button>
  )
}

function VisitDetails({ visit }: { visit: VisitView }) {
  return (
    <>
      {visit.reason && (
        <section>
          <h2>Reason</h2>
          <p>{visit.reason}</p>
        </section>
      )}
      <RecordList title="Allergies" lines={visit.allergies} show={visit.showAllergies} empty="No allergies recorded on this chart." />
      <RecordList title="Immunisation" lines={visit.immunizations} show={visit.showImmunizations} empty="No vaccine recorded for this visit." />
      <RecordList title="Pregnancy" lines={visit.findings} show={visit.showFindings} empty="No pregnancy findings recorded for this visit." />
      <RecordList title="Vital signs" lines={visit.vitals} show={visit.vitals.length > 0} />
      <RecordList title="Diagnosis" lines={visit.diagnoses} show={visit.diagnoses.length > 0} />
      {visit.notes.map((note) => (
        <section key={note.title}>
          <h2>{note.title}</h2>
          <p>{note.text}</p>
        </section>
      ))}
      <RecordList title="Ongoing problems" lines={visit.problems} show={visit.showProblems} empty="No ongoing problems on this chart." />
      <RecordList title="Goal" lines={visit.goals} show={visit.showGoals} empty="No goal recorded on this chart." />
      {visit.records.map((group) => (
        <RecordList key={group.title} title={group.title} lines={group.lines} show />
      ))}
    </>
  )
}

function RecordList({
  title,
  lines,
  show,
  empty,
}: {
  title: string
  lines: string[]
  show: boolean
  empty?: string
}) {
  if (!show) {
    return null
  }
  return (
    <section>
      <h2>{title}</h2>
      {lines.length === 0 ? (
        <p className="muted">{empty}</p>
      ) : (
        <ul>
          {lines.map((line, index) => (
            <li key={`${title}-${index}`}>{line}</li>
          ))}
        </ul>
      )}
    </section>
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
