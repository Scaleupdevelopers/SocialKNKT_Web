export const sections = [
  ['basic', 'Basic Details'],
  ['work', 'Work Experience'],
  ['education', 'Education'],
  ['location', 'Location'],
  ['pronunciation', 'Name Pronunciation'],
  ['media', 'Media'],
]
export const collections = {
  work: {
    source: 'workExperiences',
    target: 'workExperience',
    fields: ['jobTitle', 'companyName', 'employmentType'],
    start: 'startDate',
    end: 'endDate',
    current: 'currentlyWorking',
  },
  education: {
    source: 'educations',
    target: 'education',
    fields: ['school', 'degree'],
    start: 'startYear',
    end: 'endYear',
    current: 'currentlyStudying',
  },
  location: {
    source: 'places',
    target: 'placesLived',
    fields: [],
    start: 'startYear',
    end: 'endYear',
    current: 'currentlyLiving',
  },
}
export const basicFields = [
  'fname',
  'lname',
  'username',
  'dob',
  'email',
  'gender',
  'bio',
  'website',
  'phone',
]
const pick = (value, keys) =>
  Object.fromEntries(
    keys.filter((key) => value[key] !== undefined).map((key) => [key, value[key]]),
  )

export function createDraft(profile, section) {
  const config = collections[section]
  if (config) return (profile[config.source] || []).map((item) => ({ ...item }))
  if (section === 'basic')
    return Object.fromEntries(basicFields.map((key) => [key, profile[key] || '']))
  if (section === 'pronunciation') {
    return {
      phonetic_spelling: profile.phonetic_spelling || '',
      record_name: profile.record_name || '',
    }
  }
}

export function buildPayload(section, draft, profile) {
  if (section === 'pronunciation') {
    return { phonetic_spelling: draft.phonetic_spelling, record_name: draft.record_name }
  }
  // These scalars are explicitly assigned by the server even during section updates.
  const preserved = { bio: profile.bio || '', website: profile.website || '' }
  const config = collections[section]
  if (!config) {
    const initial = createDraft(profile, section)
    const changes = Object.fromEntries(
      Object.entries(draft).filter(
        ([key, value]) => JSON.stringify(value) !== JSON.stringify(initial[key]),
      ),
    )
    if (section === 'basic' && typeof changes.email === 'string') {
      changes.email = changes.email.trim().toLowerCase()
    }
    return { ...preserved, ...changes }
  }
  const keys = [
    ...config.fields,
    'countryId',
    'stateId',
    'cityId',
    config.start,
    config.end,
    config.current,
  ]
  return {
    ...preserved,
    [config.target]: draft.map((item) => {
      const entry = pick(item, keys)
      for (const key of ['countryId', 'stateId', 'cityId']) {
        if (entry[key] === '') entry[key] = null
      }
      return entry
    }),
  }
}

const requiredMessages = {
  fname: 'First name is required.',
  lname: 'Last name is required.',
  username: 'Username is required.',
  dob: 'Birth date is required.',
  email: 'Email address is required.',
  phone: 'Phone number is required.',
  gender: 'Gender is required.',
  jobTitle: 'Job title is required.',
  companyName: 'Company name is required.',
  school: 'School or college is required.',
  degree: 'Degree is required.',
  countryId: 'Country is required.',
  stateId: 'State is required.',
  cityId: 'City is required.',
  startDate: 'Start date is required.',
  endDate: 'End date is required.',
  startYear: 'Start year is required.',
  endYear: 'End year is required.',
}

function basicFieldErrors(draft, profile) {
  const requiredFields = ['fname', 'lname', 'username', 'dob', 'email', 'phone', 'gender']
  return Object.fromEntries(
    requiredFields
      .filter((key) => (key === 'fname' || profile[key]) && !draft[key]?.trim())
      .map((key) => [key, requiredMessages[key]]),
  )
}

export function validateDraft(section, draft, profile) {
  if (section === 'basic') {
    if (Object.keys(basicFieldErrors(draft, profile)).length)
      return 'Existing name, contact, birth date and gender fields cannot be cleared.'
    return ''
  }
  const config = collections[section]
  if (!config) return ''
  const editedEntries = changedEntries(draft, profile[config.source] || [])
  const required = config.fields.filter((key) => key !== 'employmentType')
  if (editedEntries.some((item) => required.some((key) => !item[key]?.trim())))
    return 'Complete the required details for each entry.'
  if (
    section === 'location' &&
    editedEntries.some((item) => !item.countryId || !item.stateId || !item.cityId)
  )
    return 'Choose country, state and city for each location.'
  return editedEntries.map((item) => validateEntryDates(section, config, item)).find(Boolean) || ''
}

function validateEntryDates(section, config, item) {
  const start = item[config.start]
  const end = item[config.end]
  const unit = section === 'work' ? 'date' : 'year'
  if (item[config.current]) return ''
  if (start && !end) return `Select an end ${unit} or mark the entry as current.`
  if (end && !start) return `Select a start ${unit}.`
  return hasReversedDates(section, config, item) ? 'End date must be on or after start date.' : ''
}

function hasReversedDates(section, config, item) {
  const start = item[config.start]
  const end = item[config.end]
  if (!start || !end) return false
  if (section === 'work') return String(end).slice(0, 10) < String(start).slice(0, 10)
  return String(end).slice(0, 4) < String(start).slice(0, 4)
}


function changedEntries(draft, savedEntries) {
  const saved = new Set(savedEntries.map((entry) => JSON.stringify(entry)))
  return draft.filter((entry) => !saved.has(JSON.stringify(entry)))
}


export function collectionFieldErrors(section, draft, profile) {
  if (section === 'basic') return basicFieldErrors(draft, profile)
  const config = collections[section]
  if (!config) return []
  const edited = new Set(changedEntries(draft, profile[config.source] || []))
  return draft.map((item) => edited.has(item) ? entryFieldErrors(section, config, item) : {})
}

function entryFieldErrors(section, config, item) {
  const required = config.fields.filter((key) => key !== 'employmentType')
  if (section === 'location') required.push('countryId', 'stateId', 'cityId')
  const errors = Object.fromEntries(
    required.filter((key) => !String(item[key] ?? '').trim()).map((key) => [key, requiredMessages[key]]),
  )
  const dateError = validateEntryDates(section, config, item)
  if (dateError) {
    const key = item[config.start] ? config.end : config.start
    errors[key] = item[key] ? dateError : requiredMessages[key]
  }
  return errors
}
