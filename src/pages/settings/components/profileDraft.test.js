import { describe, expect, it } from 'vitest'
import { buildPayload, collectionFieldErrors, createDraft, validateDraft } from './profileDraft'

const profile = {
  bio: 'Keep bio',
  website: 'https://example.org',
  fname: 'Sam',
  image: '/fallback.png',
  workExperiences: [
    { id: 'a', userId: 'u', jobTitle: 'Designer', companyName: 'A', createdAt: 1 },
    { id: 'b', jobTitle: 'Engineer', companyName: 'B' },
  ],
  educations: [{ school: 'College', startYear: '2018', endYear: '2022' }],
}
describe('profile replacement payloads', () => {
  it('preserves sibling entries and scalar fields, excludes server-owned fields', () => {
    const draft = createDraft(profile, 'work')
    draft[0].jobTitle = 'Lead'
    expect(buildPayload('work', draft, profile)).toEqual({
      bio: profile.bio,
      website: profile.website,
      workExperience: [
        { jobTitle: 'Lead', companyName: 'A' },
        { jobTitle: 'Engineer', companyName: 'B' },
      ],
    })
    expect(profile.workExperiences[0].jobTitle).toBe('Designer')
  })
  it('only clears the selected collection', () => {
    expect(buildPayload('work', [], profile)).toEqual({
      bio: profile.bio,
      website: profile.website,
      workExperience: [],
    })
  })
  it('uses model education year keys', () => {
    expect(
      buildPayload('education', createDraft(profile, 'education'), profile).education,
    ).toEqual(profile.educations)
  })
  it('keeps existing profile attachments out of an unrelated profile save', () => {
    const source = { ...profile, resume: 'cv.pdf', headshot: ['photo.png'], certificates_or_licences: ['certificate.pdf'] }
    const draft = { ...createDraft(source, 'basic'), fname: 'Alex' }
    expect(buildPayload('basic', draft, source)).toEqual({
      bio: source.bio,
      website: source.website,
      fname: 'Alex',
    })
  })
  it('allows clearing pronunciation without replacing unrelated fields', () => {
    const draft = { phonetic_spelling: '', record_name: '' }
    expect(validateDraft('pronunciation', draft, profile)).toBe('')
    expect(buildPayload('pronunciation', draft, profile)).toEqual(draft)
  })
  it('rejects unsupported basic clears and reversed dates', () => {
    expect(
      validateDraft(
        'work',
        [
          {
            jobTitle: 'Designer',
            companyName: 'A',
            startDate: '2024-01-01',
            endDate: '2023-01-01',
          },
        ],
        profile,
      ),
    ).toContain('End date')
    expect(
      validateDraft('basic', { ...createDraft(profile, 'basic'), fname: '' }, profile),
    ).toContain('cannot be cleared')
  })
})

it('requires First Name when the saved profile lacks a name', () => {
  const legacyProfile = { ...profile, fname: '' }
  const draft = { ...createDraft(legacyProfile, 'basic'), fname: '   ' }
  expect(collectionFieldErrors('basic', draft, legacyProfile)).toEqual({ fname: 'First name is required.' })
  expect(validateDraft('basic', draft, legacyProfile)).not.toBe('')
  expect(validateDraft('basic', { ...draft, fname: 'Sam' }, legacyProfile)).toBe('')
})

it('normalizes changed email without mutating the draft or other basic fields', () => {
  const draft = {
    ...createDraft(profile, 'basic'),
    email: ' Member@Example.COM ',
    fname: ' Sam ',
  }
  expect(buildPayload('basic', draft, profile)).toMatchObject({
    email: 'member@example.com',
    fname: ' Sam ',
  })
  expect(draft.email).toBe(' Member@Example.COM ')
})

it.each([
  ['2020-01-01', '2020'],
  ['2020', '2020-01-01'],
  ['2020', '2020'],
])('accepts equal location years %s and %s', (startYear, endYear) => {
  const draft = [{ countryId: 'c', stateId: 's', cityId: 't', startYear, endYear }]
  expect(validateDraft('location', draft, profile)).toBe('')
  expect(buildPayload('location', draft, profile).placesLived[0]).toMatchObject({ startYear, endYear })
})

it.each(['location', 'education'])('rejects reversed %s years across stored formats', (section) => {
  const draft = [{
    school: 'College', degree: 'BA', countryId: 'c', stateId: 's', cityId: 't',
    startYear: '2021', endYear: '2020-01-01',
  }]
  expect(validateDraft(section, draft, profile)).toContain('End date')
})

it('keeps work date validation precise within a year', () => {
  expect(validateDraft('work', [{
    jobTitle: 'Designer', companyName: 'A',
    startDate: '2024-12-01', endDate: '2024-01-01',
  }], profile)).toContain('End date')
})


it('preserves untouched legacy work entries while validating new and edited entries', () => {
  const legacy = { id: 'legacy', jobTitle: '', companyName: '', startDate: '2022-01-01', endDate: '2018-05-30' }
  const source = { ...profile, workExperiences: [legacy] }
  const added = { jobTitle: 'Engineer', companyName: 'Example', startDate: '2020-01-01', endDate: '2021-01-01' }
  expect(validateDraft('work', [{ ...legacy }, added], source)).toBe('')
  expect(buildPayload('work', [{ ...legacy }, added], source).workExperience[0]).toMatchObject({ jobTitle: '', companyName: '', startDate: legacy.startDate, endDate: legacy.endDate })
  expect(validateDraft('work', [legacy, { ...added, companyName: '' }], source)).toContain('required details')
  expect(validateDraft('work', [{ ...legacy, jobTitle: 'Edited' }, added], source)).toContain('required details')
  expect(validateDraft('work', [legacy, { ...added, endDate: '2019-01-01' }], source)).toContain('End date')
})

it('allows unchanged incomplete locations but validates newly added locations', () => {
  const legacy = { id: 'legacy', countryId: null, stateId: null, cityId: null }
  const source = { places: [legacy] }
  const added = { countryId: 'c', stateId: 's', cityId: 't', startYear: '2020', endYear: '2021' }
  expect(validateDraft('location', [{ ...legacy }, added], source)).toBe('')
  expect(validateDraft('location', [legacy, { ...added, stateId: '' }], source)).toContain('Choose country')
  expect(validateDraft('location', [], source)).toBe('')
})


describe.each([
  ['work', 'startDate', 'endDate', 'currentlyWorking', { jobTitle: 'Engineer', companyName: 'Example' }, '2020-01-01', '2022-01-01'],
  ['education', 'startYear', 'endYear', 'currentlyStudying', { school: 'College', degree: 'BA' }, '2020', '2022'],
  ['location', 'startYear', 'endYear', 'currentlyLiving', { countryId: 'c', stateId: 's', cityId: 't' }, '2020', '2022'],
])('%s date pairing', (section, startKey, endKey, currentKey, fields, start, end) => {
  it('requires the missing date and accepts a completed pair', () => {
    expect(validateDraft(section, [{ ...fields, [startKey]: start }], {})).toContain('Select an end')
    expect(validateDraft(section, [{ ...fields, [endKey]: end }], {})).toContain('Select a start')
    expect(validateDraft(section, [{ ...fields, [startKey]: start, [endKey]: end }], {})).toBe('')
    expect(validateDraft(section, [fields], {})).toBe('')
  })
  it('does not require an end for a current entry or validate a stale hidden end', () => {
    expect(validateDraft(section, [{ ...fields, [startKey]: end, [endKey]: start, [currentKey]: true }], {})).toBe('')
    expect(validateDraft(section, [{ ...fields, [startKey]: start, [currentKey]: true }], {})).toBe('')
  })
})
