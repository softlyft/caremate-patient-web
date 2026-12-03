import { fhirRead, readOwnPatient, type FhirPatient, type PatientSession } from './smart'

const WORKFLOW_EXTENSION_URL = 'urn:caremate:extension:encounter-workflow'
const WORKFLOW_SYSTEM = 'urn:caremate:workflow'

const WORKFLOWS: Record<string, WorkflowGuide> = {
  general: { label: 'General', problems: false, immunisation: false, antenatal: false, goal: false },
  consultation: { label: 'General consultation', problems: true, immunisation: false, antenatal: false, goal: false },
  immunisation: { label: 'Immunisation', problems: false, immunisation: true, antenatal: false, goal: false },
  antenatal: { label: 'Antenatal care', problems: false, immunisation: false, antenatal: true, goal: false },
  chronic: { label: 'Chronic disease review', problems: true, immunisation: false, antenatal: false, goal: true },
}

const NOTE_TITLES: Record<string, string> = {
  '10164-2': 'History',
  '29545-1': 'Examination',
  '51848-0': 'Assessment',
  '18776-5': 'Plan',
}

interface WorkflowGuide {
  label: string
  problems: boolean
  immunisation: boolean
  antenatal: boolean
  goal: boolean
}

interface Codeable {
  text?: string
  coding?: { system?: string; code?: string; display?: string }[]
}

interface Category {
  coding?: { code?: string }[]
}

interface Quantity {
  value?: number
  unit?: string
}

export interface FhirEncounter {
  resourceType: 'Encounter'
  id?: string
  status?: string
  period?: { start?: string }
  reasonCode?: { text?: string }[]
  extension?: { url?: string; valueCodeableConcept?: Codeable }[]
}

export interface FhirObservation {
  resourceType: 'Observation'
  id?: string
  category?: Category[]
  code?: Codeable
  encounter?: { reference?: string }
  valueQuantity?: Quantity
  component?: { code?: Codeable; valueQuantity?: Quantity }[]
}

export interface FhirCondition {
  resourceType: 'Condition'
  id?: string
  category?: Category[]
  code?: Codeable
  encounter?: { reference?: string }
}

export interface FhirComposition {
  resourceType: 'Composition'
  id?: string
  encounter?: { reference?: string }
  section?: { title?: string; code?: Codeable; text?: { div?: string } }[]
}

export interface FhirImmunization {
  resourceType: 'Immunization'
  id?: string
  vaccineCode?: Codeable
  encounter?: { reference?: string }
  protocolApplied?: { doseNumberPositiveInt?: number }[]
  note?: { text?: string }[]
}

export interface FhirAllergy {
  resourceType: 'AllergyIntolerance'
  id?: string
  code?: Codeable
}

export interface FhirGoal {
  resourceType: 'Goal'
  id?: string
  description?: { text?: string }
  lifecycleStatus?: string
}

interface NamedRecord {
  resourceType: string
  id?: string
  encounter?: { reference?: string }
  context?: { reference?: string } | { encounter?: { reference?: string }[] }
  code?: Codeable
  medicationCodeableConcept?: Codeable
  dosageInstruction?: { text?: string }[]
  dosage?: { text?: string }[] | { text?: string }
  conclusion?: string
  description?: string
  category?: Category[]
  vaccineCode?: Codeable
  recommendation?: { vaccineCode?: Codeable[]; dateCriterion?: { value?: string }[] }[]
  content?: { attachment?: { title?: string } }[]
}

export interface PatientChart {
  patient: FhirPatient
  encounters: FhirEncounter[]
  observations: FhirObservation[]
  conditions: FhirCondition[]
  compositions: FhirComposition[]
  immunizations: FhirImmunization[]
  allergies: FhirAllergy[]
  goals: FhirGoal[]
  prescriptions: NamedRecord[]
  medicines: NamedRecord[]
  dosesGiven: NamedRecord[]
  orders: NamedRecord[]
  results: NamedRecord[]
  procedures: NamedRecord[]
  recommendations: NamedRecord[]
  followUps: NamedRecord[]
  documents: NamedRecord[]
}

export interface RecordGroup {
  title: string
  lines: string[]
}

export interface NoteSection {
  title: string
  text: string
}

export interface VisitView {
  workflow: string
  status: string
  when: string
  reason?: string
  allergies: string[]
  immunizations: string[]
  findings: string[]
  vitals: string[]
  diagnoses: string[]
  notes: NoteSection[]
  problems: string[]
  goals: string[]
  showAllergies: boolean
  showImmunizations: boolean
  showFindings: boolean
  showProblems: boolean
  showGoals: boolean
  records: RecordGroup[]
}

interface Bundle<T extends { resourceType: string }> {
  entry?: { resource?: T }[]
}

export async function readChart(session: PatientSession): Promise<PatientChart> {
  const patient = await readOwnPatient(session)
  if (!patient.id) {
    throw new Error('The sign-in did not include a patient chart.')
  }
  const patientRef = `Patient/${patient.id}`
  const [
    encounters,
    observations,
    conditions,
    compositions,
    immunizations,
    allergies,
    goals,
    prescriptions,
    medicines,
    dosesGiven,
    orders,
    results,
    procedures,
    recommendations,
    followUps,
    documents,
  ] = await Promise.all([
    search<FhirEncounter>(session, 'Encounter', { patient: patientRef, _sort: '-date', _count: '20' }),
    search<FhirObservation>(session, 'Observation', { patient: patientRef, _sort: '-date', _count: '50' }),
    search<FhirCondition>(session, 'Condition', { patient: patientRef, _count: '50' }),
    search<FhirComposition>(session, 'Composition', { patient: patientRef, _sort: '-date', _count: '20' }),
    search<FhirImmunization>(session, 'Immunization', { patient: patientRef, _count: '20' }),
    search<FhirAllergy>(session, 'AllergyIntolerance', { patient: patientRef, _count: '20' }),
    search<FhirGoal>(session, 'Goal', { patient: patientRef, _count: '20' }),
    search<NamedRecord>(session, 'MedicationRequest', { patient: patientRef, _count: '20' }),
    search<NamedRecord>(session, 'MedicationStatement', { patient: patientRef, _count: '20' }),
    search<NamedRecord>(session, 'MedicationAdministration', { patient: patientRef, _count: '20' }),
    search<NamedRecord>(session, 'ServiceRequest', { patient: patientRef, _count: '20' }),
    search<NamedRecord>(session, 'DiagnosticReport', { patient: patientRef, _count: '20' }),
    search<NamedRecord>(session, 'Procedure', { patient: patientRef, _count: '20' }),
    search<NamedRecord>(session, 'ImmunizationRecommendation', { patient: patientRef, _count: '20' }),
    search<NamedRecord>(session, 'CarePlan', { patient: patientRef, _count: '20' }),
    search<NamedRecord>(session, 'DocumentReference', { patient: patientRef, _count: '20' }),
  ])
  return {
    patient,
    encounters,
    observations,
    conditions,
    compositions,
    immunizations,
    allergies,
    goals,
    prescriptions,
    medicines,
    dosesGiven,
    orders,
    results,
    procedures,
    recommendations,
    followUps,
    documents: documents.map(withoutDocumentData),
  }
}

export function visitView(chart: PatientChart, encounter: FhirEncounter): VisitView {
  const guide = workflowGuide(encounter)
  const observations = linked(chart.observations, encounter.id)
  const immunizations = linked(chart.immunizations, encounter.id).map(immunizationLine)
  const findings = observations.filter(isExam).map(observationLine)
  const problems = chart.conditions.filter(isProblem).map(conditionLine)
  const allergies = chart.allergies.map(allergyLine)
  const goals = chart.goals.map(goalLine)
  const notes = linked(chart.compositions, encounter.id).flatMap(noteSections)
  return {
    workflow: guide.label,
    status: statusLabel(encounter.status),
    when: encounterWhen(encounter),
    reason: encounter.reasonCode?.[0]?.text?.trim() || undefined,
    allergies,
    immunizations,
    findings,
    vitals: observations.filter((item) => !isExam(item)).map(observationLine),
    diagnoses: linked(chart.conditions, encounter.id)
      .filter((condition) => !isProblem(condition))
      .map(conditionLine),
    notes,
    problems,
    goals,
    showAllergies: guide.immunisation || allergies.length > 0,
    showImmunizations: guide.immunisation || immunizations.length > 0,
    showFindings: guide.antenatal || findings.length > 0,
    showProblems: guide.problems || problems.length > 0,
    showGoals: guide.goal || goals.length > 0,
    records: recordGroups(chart, encounter.id),
  }
}

function recordGroups(chart: PatientChart, encounterId: string | undefined): RecordGroup[] {
  const onVisit = (item: NamedRecord): boolean => linked([asLinked(item)], encounterId).length > 0
  return [
    { title: 'Prescriptions', lines: chart.prescriptions.filter(onVisit).map(medicineLine) },
    { title: 'Medicines taken', lines: chart.medicines.filter(onVisit).map(medicineLine) },
    { title: 'Medicines given', lines: chart.dosesGiven.filter(onVisit).map(medicineLine) },
    { title: 'Orders', lines: chart.orders.filter(onVisit).map((item) => codeText(item.code) || 'Order') },
    {
      title: 'Results',
      lines: chart.results.filter(onVisit).map((item) => {
        const name = codeText(item.code) || 'Result'
        return item.conclusion ? `${name}: ${item.conclusion}` : name
      }),
    },
    { title: 'Procedures', lines: chart.procedures.filter(onVisit).map((item) => codeText(item.code) || 'Procedure') },
    {
      title: 'Vaccine recommendations',
      lines: chart.recommendations.map((item) => {
        const recommendation = item.recommendation?.[0]
        const vaccine = codeText(recommendation?.vaccineCode?.[0]) || 'Vaccine'
        const due = recommendation?.dateCriterion?.[0]?.value?.slice(0, 10)
        return due ? `${vaccine} due ${due}` : vaccine
      }),
    },
    { title: 'Follow-up', lines: chart.followUps.filter(onVisit).map((item) => item.description || 'Follow-up') },
    { title: 'Documents', lines: chart.documents.filter(onVisit).map((item) => item.description || item.content?.[0]?.attachment?.title || 'Document') },
  ].filter((group) => group.lines.length > 0)
}

function asLinked(item: NamedRecord): { encounter?: { reference?: string } } {
  const context = item.context
  if (context && 'encounter' in context) {
    return { encounter: context.encounter?.[0] }
  }
  if (context && 'reference' in context) {
    return { encounter: context }
  }
  return { encounter: item.encounter }
}

function medicineLine(item: NamedRecord): string {
  const name = codeText(item.medicationCodeableConcept) || codeText(item.code) || 'Medicine'
  const directions = Array.isArray(item.dosage) ? item.dosage[0]?.text : item.dosage?.text
  const instruction = directions || item.dosageInstruction?.[0]?.text
  return instruction ? `${name} — ${instruction}` : name
}

function withoutDocumentData(document: NamedRecord): NamedRecord {
  return {
    ...document,
    content: document.content?.map((content) => ({ attachment: { title: content.attachment?.title } })),
  }
}

async function search<T extends { resourceType: string }>(
  session: PatientSession,
  resourceType: T['resourceType'],
  query: Record<string, string>,
): Promise<T[]> {
  const bundle = await fhirRead<Bundle<T>>(session, `${resourceType}?${new URLSearchParams(query).toString()}`)
  return (bundle.entry ?? [])
    .map((entry) => entry.resource)
    .filter((resource): resource is T => resource?.resourceType === resourceType)
}

function linked<T extends { encounter?: { reference?: string } }>(items: T[], encounterId: string | undefined): T[] {
  if (!encounterId) {
    return []
  }
  const reference = `Encounter/${encounterId}`
  return items.filter((item) => item.encounter?.reference === reference || item.encounter?.reference?.endsWith(`/${reference}`))
}

function workflowGuide(encounter: FhirEncounter): WorkflowGuide {
  const code = encounter.extension
    ?.find((extension) => extension.url === WORKFLOW_EXTENSION_URL)
    ?.valueCodeableConcept?.coding?.find((coding) => coding.system === WORKFLOW_SYSTEM)?.code
  return (code && WORKFLOWS[code]) || WORKFLOWS.general
}

function statusLabel(status: string | undefined): string {
  if (status === 'in-progress') {
    return 'In progress'
  }
  if (status === 'arrived') {
    return 'Arrived'
  }
  if (status === 'finished') {
    return 'Finished'
  }
  if (status === 'triaged') {
    return 'Triaged'
  }
  return status || 'Visit'
}

function encounterWhen(encounter: FhirEncounter): string {
  const start = encounter.period?.start
  if (!start) {
    return 'No start time'
  }
  const parsed = new Date(start)
  return Number.isNaN(parsed.getTime()) ? start : parsed.toLocaleString()
}

function observationLine(observation: FhirObservation): string {
  const name = codeText(observation.code) || 'Observation'
  if (observation.component?.length) {
    const parts = observation.component.map((component) => quantityText(codeText(component.code), component.valueQuantity))
    return `${name}: ${parts.join(', ')}`
  }
  return quantityText(name, observation.valueQuantity)
}

function conditionLine(condition: FhirCondition): string {
  return codeText(condition.code) || 'Condition'
}

function immunizationLine(immunization: FhirImmunization): string {
  const name = codeText(immunization.vaccineCode) || 'Vaccine'
  const dose = immunization.protocolApplied?.[0]?.doseNumberPositiveInt
  const next = immunization.note?.[0]?.text
  return [name, dose ? `dose ${dose}` : undefined, next].filter(Boolean).join(' · ')
}

function allergyLine(allergy: FhirAllergy): string {
  return codeText(allergy.code) || 'Allergy'
}

function goalLine(goal: FhirGoal): string {
  return goal.description?.text || 'Goal'
}

function noteSections(composition: FhirComposition): NoteSection[] {
  return (composition.section ?? []).flatMap((section) => {
    const text = narrativeText(section.text?.div)
    if (!text) {
      return []
    }
    const code = section.code?.coding?.[0]?.code
    return [{ title: (code && NOTE_TITLES[code]) || section.title || 'Note', text }]
  })
}

function narrativeText(value: string | undefined): string {
  if (!value) {
    return ''
  }
  return value
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function isExam(observation: FhirObservation): boolean {
  return hasCode(observation.category, 'exam')
}

function isProblem(condition: FhirCondition): boolean {
  return hasCode(condition.category, 'problem-list-item')
}

function hasCode(categories: Category[] | undefined, code: string): boolean {
  return categories?.some((category) => category.coding?.some((coding) => coding.code === code)) ?? false
}

function codeText(code: Codeable | undefined): string {
  return code?.text || code?.coding?.[0]?.display || ''
}

function quantityText(name: string, quantity: Quantity | undefined): string {
  if (quantity?.value === undefined) {
    return name
  }
  return [name, quantity.value, quantity.unit].filter((part) => part !== undefined && part !== '').join(' ')
}
