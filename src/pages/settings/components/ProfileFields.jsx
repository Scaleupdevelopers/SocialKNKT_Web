import { useId, useLayoutEffect, useRef, useState } from 'react'
import PhoneInput, { parsePhoneNumber } from 'react-phone-number-input'
import 'react-phone-number-input/style.css'
import { collections } from './profileDraft'
import { LocationFields, ProfileDropdown } from './LocationFields'
import { PronunciationRecorder } from '../../onboarding/Pronunciation'
const editIcon = '/assets/logo_icons/profile-edit-outline.svg'
const deleteIcon = '/assets/logo_icons/profile-delete-outline.svg'

const labels = {
  fname: 'First Name',
  lname: 'Last Name',
  username: 'User Name',
  dob: 'Birth date',
  email: 'Email address',
  phone: 'Phone',
  website: 'Website',
  jobTitle: 'Job Title',
  companyName: 'Company Name',
  employmentType: 'Employment Type',
  school: 'School / College',
  degree: 'Degree',
  phonetic_spelling: 'Phonetic spelling',
}
const inputTypes = { dob: 'date', email: 'email', website: 'url', phone: 'tel' }
export function Field({ name, value, onChange, type = 'text', required = false, error, ...rest }) {
  const labelId = useId()
  const errorId = labelId + '-error'
  return (
    <label>
      <span id={labelId}>{labels[name] || name}</span>
      <input
        {...rest}
        {...(error && { 'aria-labelledby': labelId, 'aria-describedby': errorId, 'aria-invalid': true })}
        required={required}
        type={type}
        value={value || ''}
        onChange={(event) => onChange(event.target.value)}
      />
      {error && <small id={errorId} className="profile-field-error" role="alert">{error}</small>}
    </label>
  )
}

function BasicFields({ draft, onChange, errors }) {
  const id = useId()
  const change = (key, value) => onChange({ ...draft, [key]: value })
  return (
    <>
      <div className="edit-profile-grid">
        {['fname', 'lname', 'username', 'dob'].map((key) => (
          <Field
            key={key}
            name={key}
            aria-required={key === 'fname' || undefined}
            error={errors[key]}
            type={inputTypes[key]}
            value={key === 'dob' ? draft[key].slice(0, 10) : draft[key]}
            onChange={(value) => change(key, value)}
          />
        ))}
      </div>
      <Field
        name="email"
        error={errors.email}
        type="email"
        value={draft.email}
        onChange={(value) => change('email', value)}
      />
      <div>
        <fieldset className="profile-gender" aria-invalid={Boolean(errors.gender) || undefined}
          aria-describedby={errors.gender ? id + '-gender-error' : undefined}>
          <legend>Gender</legend>
          {['Male', 'Female', 'Transgender', 'Gender Neutral', 'Non Binary', 'Other'].map(
            (gender) => (
              <label key={gender}>
                <input
                  type="radio"
                  name="gender"
                  checked={draft.gender.toLowerCase() === gender.toLowerCase()}
                  onChange={() => change('gender', gender)}
                />
                {gender}
              </label>
            ),
          )}
        </fieldset>
        {errors.gender && <small id={id + '-gender-error'} className="profile-field-error" role="alert">{errors.gender}</small>}
      </div>
      <label>
        Bio
        <textarea value={draft.bio} onChange={(event) => change('bio', event.target.value)} />
      </label>
      <div className="edit-profile-grid">
        <div className="profile-phone-field">
          <label htmlFor="edit-profile-phone">Phone</label>
          <PhoneInput
            id="edit-profile-phone"
            aria-invalid={Boolean(errors.phone) || undefined}
            aria-describedby={errors.phone ? id + '-phone-error' : undefined}
            name="phone"
            international
            defaultCountry="US"
            countrySelectProps={{ 'aria-label': 'Phone country' }}
            value={parsePhoneNumber(draft.phone, 'US')?.number || draft.phone || undefined}
            onChange={(value) => change('phone', value || '')}
            placeholder="Enter your number"
          />
          {errors.phone && <small id={id + '-phone-error'} className="profile-field-error" role="alert">{errors.phone}</small>}
        </div>
        <Field
          name="website"
          type="url"
          value={draft.website}
          onChange={(value) => change('website', value)}
        />
      </div>
    </>
  )
}

const collectionCopy = {
  work: { title: 'Work Experience', add: 'Add work experience', current: 'I currently work here' },
  education: { title: 'Education', add: 'Add education', current: 'I currently study here' },
  location: { title: 'Location', add: 'Add location', current: 'I currently live here' },
}

function collectionTitle(section, item) {
  const values = {
    work: [item.jobTitle, item.companyName],
    education: [item.school, item.degree],
    location: [[item.cityName, item.stateName, item.countryName].filter(Boolean).join(', ')],
  }
  return values[section].find((value) => value?.trim())?.trim() || collectionCopy[section].title
}

function CollectionFields({ section, draft, onChange, errors }) {
  const [editing, setEditing] = useState(null)
  const config = collections[section]
  const copy = collectionCopy[section]
  const update = (index, next) => {
    setEditing(index)
    onChange(draft.map((item, position) => (position === index ? next : item)))
  }
  const hasDetails = (item) => [
    ...config.fields, 'countryId', 'stateId', 'cityId',
    'countryName', 'stateName', 'cityName', config.start, config.end,
  ].some((key) => String(item[key] ?? '').trim() !== '')
  const entries = draft.map((item, index) => ({
    item, index, invalid: Object.keys(errors[index] || {}).length > 0,
  }))
    .filter(({ item, index, invalid }) => index === editing || hasDetails(item) || invalid)
  const add = () => {
    const emptyIndex = draft.findIndex((item) => !hasDetails(item))
    if (emptyIndex >= 0) {
      setEditing(emptyIndex)
      return
    }
    setEditing(draft.length)
    onChange([...draft, { [config.current]: false }])
  }
  const remove = (index) => {
    setEditing(null)
    onChange(draft.filter((_, position) => position !== index))
  }
  const toggle = (index) => {
    if (editing !== index) return setEditing(index)
    if (!hasDetails(draft[index])) return remove(index)
    setEditing(null)
  }
  return (
    <>
      <div className="profile-section-heading">
        <h3>{copy.title}</h3>
        <button className="profile-add-entry" type="button" onClick={add}>
          <span aria-hidden="true">+</span> {copy.add}
        </button>
      </div>
      {!entries.length && <div className="profile-empty-entries">
        <strong>No {copy.title.toLowerCase()} added yet</strong>
        <p>Select “{copy.add}” to add your details.</p>
      </div>}
      {entries.map(({ item, index, invalid }) => {
        const expanded = editing === index || invalid
        return (
          <div className={`profile-collection-item${invalid ? ' has-error' : ''}`} key={index}>
            <div className="profile-summary-heading">
              <h4>{collectionTitle(section, item)}</h4>
              <div className="profile-summary-actions">
                <button
                  type="button"
                  aria-label={`${expanded ? 'Collapse' : 'Edit'} entry ${index + 1}`}
                  aria-expanded={expanded}
                  disabled={invalid}
                  onClick={() => toggle(index)}
                >
                  {expanded ? <span aria-hidden="true">⌃</span> : <img src={editIcon} alt="" />}
                </button>
                <button type="button" aria-label={`Remove entry ${index + 1}`} onClick={() => remove(index)}>
                  <img src={deleteIcon} alt="" />
                </button>
              </div>
            </div>
            {expanded ? (
              <CollectionEntry section={section} item={item} errors={errors[index]} onChange={(next) => update(index, next)} />
            ) : <CollectionSummary section={section} item={item} />}
          </div>
        )
      })}
    </>
  )
}

function CollectionEntry({ section, item, onChange, errors = {} }) {
  const config = collections[section]
  const change = (key, value) => onChange({ ...item, [key]: value })
  return (
    <fieldset className="profile-entry">
      <legend className="profile-sr-only">{collectionCopy[section].title} details</legend>
      <div className="edit-profile-grid">
        {config.fields.filter((key) => key !== 'employmentType').map((key) => (
          <Field key={key} name={key} value={item[key]} error={errors[key]} onChange={(value) => change(key, value)} />
        ))}
        {section === 'work' && (
          <ProfileSelect label="Employment Type" value={item.employmentType}
            options={['Full Time', 'Part Time', 'Flex/Hybrid', 'Seasonal']}
            onChange={(value) => change('employmentType', value)} />
        )}
      </div>
      <div className="edit-profile-grid profile-location-grid">
        <LocationFields value={item} onChange={onChange} errors={errors} />
      </div>
      <div className="edit-profile-grid">
        <EntryDate section={section} label={section === 'work' ? 'Start Date' : 'Start Year'}
          error={errors[config.start]} value={item[config.start]} onChange={(value) => change(config.start, value)} />
        {!item[config.current] && (
          <EntryDate section={section} label={section === 'work' ? 'End Date' : 'End Year'}
            error={errors[config.end]} value={item[config.end]} onChange={(value) => change(config.end, value)} />
        )}
      </div>
      <label className="profile-current">
        <input type="checkbox" checked={Boolean(item[config.current])}
          onChange={(event) => onChange({ ...item, [config.current]: event.target.checked, [config.end]: event.target.checked ? '' : item[config.end] })} />
        {collectionCopy[section].current}
      </label>
    </fieldset>
  )
}

function ProfileSelect({ label, value, options, onChange, error }) {
  return <ProfileDropdown label={label} value={value} error={error}
    options={options.map((option) => ({ value: option, label: option }))} onChange={onChange} />
}

function EntryDate({ section, label, value, onChange, error }) {
  if (section === 'work') return <Field name={label} error={error} type="date" value={value?.slice(0, 10)} onChange={onChange} />
  const year = String(value || '').slice(0, 4)
  const currentYear = new Date().getFullYear()
  const years = Array.from({ length: 76 }, (_, index) => String(currentYear - index))
  return <ProfileSelect label={label} value={year} error={error} options={years} onChange={onChange} />
}

function CollectionSummary({ section, item }) {
  const config = collections[section]
  const location = [item.cityName, item.stateName, item.countryName].filter(Boolean).join(', ')
  const date = (value) => {
    if (!value) return ''
    if (section !== 'work') return String(value).slice(0, 4)
    const parsed = new Date(value)
    return Number.isNaN(parsed.getTime())
      ? value
      : parsed.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
  }
  const dates = [
    date(item[config.start]),
    item[config.current] ? 'Present' : date(item[config.end]),
  ]
    .filter(Boolean)
    .join(section === 'work' ? ', ' : '-')
  const lines =
    section === 'work'
      ? [
          item.jobTitle,
          [item.companyName, item.employmentType].filter(Boolean).join(', '),
          location,
          dates,
        ]
      : [item.school, item.degree, location, dates]
  return (
    <div className={`profile-summary-card profile-summary-${section}`}>
      {!lines.some(Boolean) && <p>New entry — add your details.</p>}
      {lines.filter((line) => line && line.trim() !== collectionTitle(section, item)).map((line, index) => (
        <p key={index}>{line}</p>
      ))}
    </div>
  )
}

export function ProfileFields({ section, draft, onChange, onBusy, errors = [] }) {
  const [recordingRevision, setRecordingRevision] = useState(0)
  const [recordingPending, setRecordingPending] = useState(false)
  const latestDraft = useRef(draft)
  useLayoutEffect(() => {
    latestDraft.current = draft
  }, [draft])
  if (section === 'basic') return <BasicFields draft={draft} onChange={onChange} errors={errors} />
  if (collections[section])
    return <CollectionFields section={section} draft={draft} onChange={onChange} errors={errors} />
  return (
    <div className="profile-pronunciation-panel">
      <Field
        name="phonetic_spelling"
        value={draft.phonetic_spelling}
        onChange={(value) => onChange({ ...draft, phonetic_spelling: value })}
      />
      <PronunciationRecorder
        key={recordingRevision}
        value={draft.record_name}
        onChange={(value) => onChange({ ...latestDraft.current, record_name: value })}
        onBusy={onBusy}
        onPending={setRecordingPending}
      />
      {draft.record_name && (
        <button className="profile-add-entry" type="button" disabled={recordingPending}
          onClick={() => {
            onChange({ ...latestDraft.current, record_name: '' })
            setRecordingRevision((value) => value + 1)
          }}>
          Remove recording
        </button>
      )}
    </div>
  )
}
