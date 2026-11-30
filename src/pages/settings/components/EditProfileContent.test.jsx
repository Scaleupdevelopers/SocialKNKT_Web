// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { toast } from 'react-toastify'
import { EditProfileContent } from './EditProfileContent'
import { LocationFields, ProfileDropdown } from './LocationFields'
import { useProfile } from '../../../context/ProfileContext'
import {
  completeProfile,
  updateProfile,
  uploadFile,
  getCountries,
} from '../../../action/action'

vi.mock('react-toastify', () => ({ toast: { success: vi.fn() } }))

vi.mock('../../../context/ProfileContext', () => ({
  useProfile: vi.fn(),
  normalizeProfile: (data) => ({ ...data, fullName: `${data.fname} ${data.lname}` }),
}))
vi.mock('../../../action/action', async (original) => ({
  ...(await original()),
  updateProfile: vi.fn(),
  completeProfile: vi.fn(),
  uploadFile: vi.fn(),
  getCountries: vi.fn().mockResolvedValue({ data: [] }),
  getStates: vi.fn().mockResolvedValue({ data: [] }),
  getCities: vi.fn().mockResolvedValue({ data: [] }),
}))

const profile = {
  id: 'user',
  fname: 'Sam',
  lname: 'Lee',
  username: 'sam',
  email: 'sam@example.org',
  bio: 'Original',
  website: '',
  workExperiences: [],
}
let setProfile
beforeEach(() => {
  vi.clearAllMocks()
  setProfile = vi.fn()
  useProfile.mockReturnValue({
    profile,
    isLoading: false,
    error: null,
    setProfile,
    refreshProfile: vi.fn(),
  })
})
afterEach(cleanup)

it('saves and clears pronunciation through the mobile complete-profile contract', async () => {
  const source = {
    ...profile,
    phonetic_spelling: 'Sam',
    record_name: 'https://example.org/name.webm',
  }
  useProfile.mockReturnValue({ profile: source, setProfile })
  completeProfile.mockResolvedValue({
    status: true,
    data: { ...source, phonetic_spelling: '' },
  })
  render(<EditProfileContent />)
  fireEvent.click(screen.getByRole('button', { name: 'Name Pronunciation' }))
  fireEvent.change(screen.getByLabelText(/Phonetic spelling/i), { target: { value: '' } })
  fireEvent.click(screen.getByText('Save'))
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Profile saved.'))
  expect(screen.queryByText('Profile saved.')).not.toBeInTheDocument()
  expect(completeProfile).toHaveBeenCalledWith({
    phonetic_spelling: '',
    record_name: source.record_name,
  })
  expect(updateProfile).not.toHaveBeenCalled()
})

it('keeps the same draft mounted through background refresh, failure and retry', () => {
  const refreshProfile = vi.fn()
  const context = { profile, setProfile, refreshProfile }
  useProfile.mockReturnValue(context)
  const view = render(<EditProfileContent />)
  const input = screen.getByLabelText('First Name')
  fireEvent.change(input, { target: { value: 'Unsaved name' } })

  useProfile.mockReturnValue({ ...context, isLoading: true })
  view.rerender(<EditProfileContent />)
  expect(screen.getByLabelText('First Name')).toBe(input)
  expect(input.value).toBe('Unsaved name')
  expect(screen.getByRole('status', { name: 'Refreshing profile…' })).toHaveClass(
    'loading-skeleton-field',
  )

  useProfile.mockReturnValue({ ...context, error: new Error('Refresh failed') })
  view.rerender(<EditProfileContent />)
  expect(screen.getByLabelText('First Name')).toBe(input)
  expect(input.value).toBe('Unsaved name')
  fireEvent.click(screen.getByText('Retry'))
  expect(refreshProfile).toHaveBeenCalledTimes(1)

  useProfile.mockReturnValue({ ...context, isLoading: true })
  view.rerender(<EditProfileContent />)
  useProfile.mockReturnValue({ ...context, profile: { ...profile, fname: 'Refreshed name' } })
  view.rerender(<EditProfileContent />)
  expect(screen.getByLabelText('First Name')).toBe(input)
  expect(input.value).toBe('Unsaved name')
  fireEvent.click(screen.getByText('Cancel'))
  expect(screen.getByLabelText('First Name').value).toBe('Refreshed name')
  expect(updateProfile).not.toHaveBeenCalled()
})

it('loads real values and cancels edits without sending requests', () => {
  render(<EditProfileContent />)
  fireEvent.change(screen.getByLabelText('First Name'), { target: { value: 'Changed' } })
  fireEvent.click(screen.getByText('Cancel'))
  expect(screen.getByLabelText('First Name').value).toBe('Sam')
  expect(updateProfile).not.toHaveBeenCalled()
})
it('retains draft on failure and retries a save with normalized context update', async () => {
  updateProfile
    .mockRejectedValueOnce(new Error('private server details'))
    .mockResolvedValueOnce({ status: true, data: { ...profile, fname: 'Alex' } })
  render(<EditProfileContent />)
  fireEvent.change(screen.getByLabelText('First Name'), { target: { value: 'Alex' } })
  fireEvent.click(screen.getByText('Save'))
  await screen.findByRole('alert')
  expect(screen.getByLabelText('First Name').value).toBe('Alex')
  expect(screen.getByRole('alert').textContent).not.toContain('private server details')
  fireEvent.click(screen.getByText('Save'))
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Profile saved.'))
  expect(screen.queryByText('Profile saved.')).not.toBeInTheDocument()
  expect(updateProfile).toHaveBeenLastCalledWith({
    bio: 'Original',
    website: '',
    fname: 'Alex',
  })
  expect(setProfile).toHaveBeenCalledWith(
    expect.objectContaining({ fname: 'Alex', fullName: 'Alex Lee' }),
  )
})
it('prevents duplicate submissions while saving', async () => {
  let resolve
  updateProfile.mockImplementation(
    () =>
      new Promise((done) => {
        resolve = done
      }),
  )
  render(<EditProfileContent />)
  fireEvent.click(screen.getByText('Save'))
  fireEvent.submit(screen.getByText('Saving…').closest('form'))
  expect(updateProfile).toHaveBeenCalledTimes(1)
  resolve({ status: true, data: profile })
  await waitFor(() => expect(screen.getByText('Save').disabled).toBe(false))
})
it('shows loading and retries load failure', () => {
  const retry = vi.fn()
  useProfile.mockReturnValue({ isLoading: true })
  const view = render(<EditProfileContent />)
  expect(screen.getByRole('status').textContent).toContain('Loading')
  useProfile.mockReturnValue({ profile: null, error: new Error(), refreshProfile: retry })
  view.rerender(<EditProfileContent />)
  fireEvent.click(screen.getByText('Retry'))
  expect(retry).toHaveBeenCalledTimes(1)
})

it('uploads media to a draft and saves only changed fields', async () => {
  uploadFile.mockResolvedValue('https://example.org/resume.pdf')
  updateProfile.mockResolvedValue({
    status: true,
    data: { ...profile, resume: 'https://example.org/resume.pdf' },
  })
  render(<EditProfileContent />)
  fireEvent.click(screen.getByRole('button', { name: 'Media' }))
  const file = new File(['test'], 'resume.pdf', { type: 'application/pdf' })
  fireEvent.change(screen.getByLabelText('Resume'), { target: { files: [file] } })
  await screen.findByText('Resume 1')
  expect(updateProfile).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Save'))
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Profile saved.'))
  expect(screen.queryByText('Profile saved.')).not.toBeInTheDocument()
  expect(updateProfile).toHaveBeenCalledWith({
    bio: 'Original',
    website: '',
    resume: 'https://example.org/resume.pdf',
  })
})

it('rejects unsupported media before requesting upload', async () => {
  render(<EditProfileContent />)
  fireEvent.click(screen.getByRole('button', { name: 'Media' }))
  fireEvent.change(screen.getByLabelText('Profile photo'), {
    target: { files: [new File(['test'], 'file.svg', { type: 'image/svg+xml' })] },
  })
  expect(screen.getByRole('alert').textContent).toContain('supported image')
  expect(uploadFile).not.toHaveBeenCalled()
})

it('removes an entry without losing its siblings on save', async () => {
  const source = {
    ...profile,
    workExperiences: [
      { jobTitle: 'Designer', companyName: 'A' },
      { jobTitle: 'Engineer', companyName: 'B' },
    ],
  }
  useProfile.mockReturnValue({ profile: source, setProfile })
  updateProfile.mockResolvedValue({
    status: true,
    data: { ...source, workExperiences: [source.workExperiences[1]] },
  })
  render(<EditProfileContent />)
  fireEvent.click(screen.getByRole('button', { name: 'Work Experience' }))
  fireEvent.click(screen.getByRole('button', { name: 'Remove entry 1' }))
  fireEvent.click(screen.getByText('Save'))
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Profile saved.'))
  expect(screen.queryByText('Profile saved.')).not.toBeInTheDocument()
  expect(updateProfile).toHaveBeenCalledWith({
    bio: 'Original',
    website: '',
    workExperience: [{ jobTitle: 'Engineer', companyName: 'B' }],
  })
})

it('starts collapsed, preserves edits when collapsed, and Cancel restores saved cards', () => {
  const source = {
    ...profile,
    workExperiences: [
      {
        jobTitle: 'Product Designer',
        companyName: 'WaveStudio',
        employmentType: 'Full-time',
        cityName: 'Bangalore',
        countryName: 'India',
        startDate: '2022-03-01',
        currentlyWorking: true,
      },
    ],
  }
  useProfile.mockReturnValue({ profile: source, setProfile })
  render(<EditProfileContent />)
  fireEvent.click(screen.getByRole('button', { name: 'Work Experience' }))
  expect(screen.queryByLabelText('Job Title')).toBeNull()
  expect(screen.getByText('March 2022, Present')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Edit entry 1' }))
  fireEvent.change(screen.getByLabelText('Job Title'), { target: { value: 'Lead Designer' } })
  fireEvent.click(screen.getByRole('button', { name: /Collapse entry/ }))
  expect(screen.getByText('Lead Designer')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Edit entry 1' }))
  expect(screen.getByLabelText('Job Title').value).toBe('Lead Designer')
  fireEvent.click(screen.getByText('Cancel'))
  expect(screen.queryByLabelText('Job Title')).toBeNull()
  expect(screen.getByText('Product Designer')).toBeTruthy()
  expect(updateProfile).not.toHaveBeenCalled()
})

it('expands Add, keeps siblings, and Cancel removes the new draft', () => {
  useProfile.mockReturnValue({
    profile: { ...profile, educations: [{ school: 'Saved college', degree: 'Design' }] },
    setProfile,
  })
  render(<EditProfileContent />)
  fireEvent.click(screen.getByRole('button', { name: 'Education', exact: true }))
  fireEvent.click(screen.getByText('Add education'))
  expect(screen.getByLabelText('School / College')).toBeTruthy()
  expect(screen.getByText('Saved college')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('School / College'), {
    target: { value: 'Draft college' },
  })
  fireEvent.click(screen.getByRole('button', { name: /Collapse entry/ }))
  fireEvent.click(screen.getByText('Save'))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(document.querySelectorAll('.profile-collection-item.has-error')).toHaveLength(1)
  expect(updateProfile).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Cancel'))
  expect(screen.queryByText('Draft college')).toBeNull()
  expect(screen.getByText('Saved college')).toBeTruthy()
})

it('keeps a saved selection and shows loading inside the openable dropdown without shimmer', async () => {
  let resolveCountries
  getCountries.mockReturnValueOnce(
    new Promise((resolve) => {
      resolveCountries = resolve
    }),
  )
  const value = { countryId: 'ca', countryName: 'Canada' }
  const onChange = vi.fn()
  render(<LocationFields value={value} onChange={onChange} />)
  const country = screen.getByRole('combobox', { name: 'Country' })
  expect(country).toBeEnabled()
  expect(country).toHaveAttribute('aria-busy', 'true')
  expect(country).toHaveTextContent('Canada')
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  fireEvent.click(country)
  expect(screen.getByRole('listbox')).toHaveTextContent('Loading country…')
  expect(document.querySelector('.loading-skeleton')).toBeNull()
  fireEvent.keyDown(country, { key: 's' })
  await act(async () => resolveCountries({ data: [{ id: 'af', name: 'Afghanistan' }, { id: 'ca', name: 'Canada' }] }))
  expect(country).toBeEnabled()
  expect(country).toHaveTextContent('Canada')
  expect(country).toHaveAttribute('aria-busy', 'false')
  expect(screen.queryByText('Loading country…')).not.toBeInTheDocument()
  fireEvent.keyDown(country, { key: 'Enter' })
  expect(onChange).not.toHaveBeenCalled()
  expect(country).toHaveTextContent('Canada')
})


it('selects the saved phone country and saves a changed international number', async () => {
  const source = { ...profile, phone: '+442079460018' }
  useProfile.mockReturnValue({ profile: source, setProfile })
  updateProfile.mockResolvedValue({ status: true, data: source })
  render(<EditProfileContent />)
  expect(screen.getByRole('combobox', { name: 'Phone country' }).value).toBe('GB')
  fireEvent.change(screen.getByRole('combobox', { name: 'Phone country' }), {
    target: { value: 'IN' },
  })
  fireEvent.change(screen.getByLabelText('Phone'), { target: { value: '+919876543210' } })
  fireEvent.click(screen.getByText('Save'))
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Profile saved.'))
  expect(screen.queryByText('Profile saved.')).not.toBeInTheDocument()
  expect(updateProfile).toHaveBeenCalledWith({
    bio: 'Original', website: '', phone: '+919876543210',
  })
})

it('displays a legacy national phone without rewriting it on an unrelated save', async () => {
  const source = { ...profile, phone: '(213) 373-4253' }
  useProfile.mockReturnValue({ profile: source, setProfile })
  updateProfile.mockResolvedValue({ status: true, data: source })
  render(<EditProfileContent />)
  expect(screen.getByRole('combobox', { name: 'Phone country' }).value).toBe('US')
  expect(screen.getByLabelText('Phone').value.replace(/\D/g, '')).toBe('12133734253')
  fireEvent.change(screen.getByLabelText('First Name'), { target: { value: 'Alex' } })
  fireEvent.click(screen.getByText('Save'))
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Profile saved.'))
  expect(screen.queryByText('Profile saved.')).not.toBeInTheDocument()
  expect(updateProfile).toHaveBeenCalledWith({ bio: 'Original', website: '', fname: 'Alex' })
})


it.each([
  ['Headshots', 'headshot'],
  ['Certificates or licences', 'certificates_or_licences'],
])('adds and removes %s while preserving existing attachments', async (label, key) => {
  const source = { ...profile, [key]: ['https://example.org/old.png'] }
  useProfile.mockReturnValue({ profile: source, setProfile })
  uploadFile.mockResolvedValue('https://example.org/new.png')
  updateProfile.mockResolvedValue({ status: true, data: source })
  render(<EditProfileContent />)
  fireEvent.click(screen.getByRole('button', { name: 'Media', exact: true }))
  fireEvent.change(screen.getByLabelText(label, { exact: true }), {
    target: { files: [new File(['image'], 'new.png', { type: 'image/png' })] },
  })
  await screen.findByText(`${label} 2`)
  fireEvent.click(screen.getByRole('button', { name: `Remove ${label} 1` }))
  fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }))
  await waitFor(() => expect(updateProfile).toHaveBeenCalledWith({
    bio: 'Original', website: '', [key]: ['https://example.org/new.png'],
  }))
})

it('retains a media draft after failed upload and permits retry', async () => {
  uploadFile.mockRejectedValueOnce(new Error('Upload failed')).mockResolvedValueOnce('https://example.org/retry.pdf')
  render(<EditProfileContent />)
  fireEvent.click(screen.getByRole('button', { name: 'Media', exact: true }))
  const file = new File(['pdf'], 'retry.pdf', { type: 'application/pdf' })
  fireEvent.change(screen.getByLabelText('Resume'), { target: { files: [file] } })
  expect(await screen.findByRole('alert')).toHaveTextContent('Unable to upload')
  fireEvent.change(screen.getByLabelText('Resume'), { target: { files: [file] } })
  await screen.findByText('Resume 1')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(updateProfile).not.toHaveBeenCalled()
})


it('removes saved pronunciation audio without changing its phonetic spelling', async () => {
  const source = { ...profile, phonetic_spelling: 'Sam', record_name: 'https://example.org/name.m4a' }
  useProfile.mockReturnValue({ profile: source, setProfile })
  completeProfile.mockResolvedValue({ status: true, data: { ...source, record_name: '' } })
  render(<EditProfileContent />)
  fireEvent.click(screen.getByRole('button', { name: 'Name Pronunciation' }))
  expect(screen.getByLabelText('Pronunciation preview')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Remove recording' }))
  expect(screen.queryByLabelText('Pronunciation preview')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }))
  await waitFor(() => expect(completeProfile).toHaveBeenCalledWith({ phonetic_spelling: 'Sam', record_name: '' }))
})

it('accepts a resume up to the mobile 15 MB limit and rejects larger files', async () => {
  uploadFile.mockResolvedValue('https://example.org/resume.pdf')
  render(<EditProfileContent />)
  fireEvent.click(screen.getByRole('button', { name: 'Media' }))
  const file = new File(['pdf'], 'resume.pdf', { type: 'application/pdf' })
  Object.defineProperty(file, 'size', { value: 15 * 1024 * 1024 })
  fireEvent.change(screen.getByLabelText('Resume'), { target: { files: [file] } })
  await screen.findByText('Resume 1')
  const tooLarge = new File(['pdf'], 'large.pdf', { type: 'application/pdf' })
  Object.defineProperty(tooLarge, 'size', { value: 15 * 1024 * 1024 + 1 })
  fireEvent.change(screen.getByLabelText('Resume'), { target: { files: [tooLarge] } })
  expect(screen.getByRole('alert')).toHaveTextContent('15 MB')
  expect(uploadFile).toHaveBeenCalledTimes(1)
})

it('removes a newly recorded preview and revokes its URL before saving', async () => {
  const devices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices')
  const createURL = URL.createObjectURL
  const revokeURL = URL.revokeObjectURL
  class Recorder {
    static isTypeSupported() { return true }
    constructor() { this.mimeType = 'audio/webm'; this.state = 'inactive' }
    start() { this.state = 'recording' }
    stop() {
      this.state = 'inactive'
      this.ondataavailable?.({ data: new Blob(['audio'], { type: 'audio/webm' }) })
      this.onstop?.()
    }
  }
  vi.stubGlobal('MediaRecorder', Recorder)
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }) },
  })
  URL.createObjectURL = vi.fn().mockReturnValue('blob:new-audio')
  URL.revokeObjectURL = vi.fn()
  uploadFile.mockResolvedValue('https://example.org/new-audio.webm')
  completeProfile.mockResolvedValue({ status: true, data: profile })
  try {
    render(<EditProfileContent />)
    fireEvent.click(screen.getByRole('button', { name: 'Name Pronunciation' }))
    fireEvent.click(screen.getByRole('button', { name: 'Record name' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Stop recording' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Remove recording' })).toBeEnabled())
    expect(screen.getByLabelText('Pronunciation preview')).toHaveAttribute('src', 'blob:new-audio')
    fireEvent.click(screen.getByRole('button', { name: 'Remove recording' }))
    expect(screen.queryByLabelText('Pronunciation preview')).not.toBeInTheDocument()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:new-audio')
    fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }))
    await waitFor(() => expect(completeProfile).toHaveBeenCalledWith({ phonetic_spelling: '', record_name: '' }))
  } finally {
    cleanup()
    vi.unstubAllGlobals()
    if (devices) Object.defineProperty(navigator, 'mediaDevices', devices)
    else delete navigator.mediaDevices
    URL.createObjectURL = createURL
    URL.revokeObjectURL = revokeURL
  }
})


it('supports keyboard selection and escape in the styled dropdown', () => {
  const onChange = vi.fn()
  render(<ProfileDropdown label="Country" value="ca" options={[
    { value: 'ca', label: 'Canada' }, { value: 'in', label: 'India' },
  ]} onChange={onChange} />)
  const trigger = screen.getByRole('combobox', { name: 'Country' })
  fireEvent.keyDown(trigger, { key: 'ArrowDown' })
  expect(trigger).toHaveAttribute('aria-expanded', 'true')
  fireEvent.keyDown(trigger, { key: 'ArrowDown' })
  fireEvent.keyDown(trigger, { key: 'Enter' })
  expect(onChange).toHaveBeenCalledWith('in')
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  fireEvent.click(trigger)
  fireEvent.keyDown(trigger, { key: 'Escape' })
  expect(trigger).toHaveAttribute('aria-expanded', 'false')
})


it.each([
  ['Work Experience', 'workExperiences', 'Add work experience'],
  ['Education', 'educations', 'Add education'],
  ['Location', 'places', 'Add location'],
])('shows an empty state for metadata-only %s records', (section, source, addLabel) => {
  useProfile.mockReturnValue({ profile: { ...profile, [source]: [{ id: 'blank', countryName: '  ', countryId: null }] }, setProfile })
  render(<EditProfileContent />)
  fireEvent.click(screen.getByRole('button', { name: section, exact: true }))
  expect(screen.getByText(`No ${section.toLowerCase()} added yet`)).toBeVisible()
  expect(screen.queryByText('New entry — add your details.')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Edit entry 1' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: new RegExp(addLabel, 'i') }))
  expect(screen.getByRole('button', { name: 'Collapse entry 1' })).toBeVisible()
  expect(document.querySelectorAll('.profile-collection-item')).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: 'Collapse entry 1' }))
  expect(screen.getByText(`No ${section.toLowerCase()} added yet`)).toBeVisible()
})


it('reveals an invalid blank draft after switching to another entry', () => {
  useProfile.mockReturnValue({ profile: { ...profile, workExperiences: [{ jobTitle: 'Engineer', companyName: 'Example' }] }, setProfile })
  render(<EditProfileContent />)
  fireEvent.click(screen.getByRole('button', { name: 'Work Experience', exact: true }))
  fireEvent.click(screen.getByRole('button', { name: /Add work experience/i }))
  fireEvent.click(screen.getByRole('button', { name: 'Edit entry 1' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Edit entry 2' })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Edit entry 2' }))
  expect(screen.getByLabelText('Job Title')).toHaveAttribute('aria-invalid', 'true')
  expect(screen.getByLabelText('Company Name')).toHaveAttribute('aria-invalid', 'true')
  expect(updateProfile).not.toHaveBeenCalled()
})


it.each([
  ['Work Experience', 'workExperiences', { jobTitle: 'Engineer', companyName: 'Example' }],
  ['Education', 'educations', { school: 'College', degree: 'BA' }],
  ['Location', 'places', { countryId: 'c', stateId: 's', cityId: 't', cityName: 'City' }],
])('keeps Save and Cancel visible before editing %s values', (section, source, entry) => {
  useProfile.mockReturnValue({ profile: { ...profile, [source]: [entry] }, setProfile })
  render(<EditProfileContent />)
  fireEvent.click(screen.getByRole('button', { name: section, exact: true }))
  fireEvent.click(screen.getByRole('button', { name: 'Edit entry 1' }))
  expect(screen.getByRole('button', { name: 'Save', exact: true })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel', exact: true }))
  expect(screen.getByRole('button', { name: 'Save', exact: true })).toBeVisible()
  expect(updateProfile).not.toHaveBeenCalled()
})


it.each([
  ['Work Experience', 'workExperiences', { jobTitle: 'Software Engineer', companyName: 'Example' }, 'Software Engineer', 'Example'],
  ['Education', 'educations', { school: 'Example University', degree: 'Bachelor of Science' }, 'Example University', 'Bachelor of Science'],
  ['Location', 'places', { cityName: 'Bhopal', stateName: 'Madhya Pradesh', countryName: 'India' }, 'Bhopal, Madhya Pradesh, India', null],
])('uses actual details instead of numbered %s headings', (section, source, item, title, detail) => {
  useProfile.mockReturnValue({ profile: { ...profile, [source]: [item] }, setProfile })
  render(<EditProfileContent />)
  fireEvent.click(screen.getByRole('button', { name: section, exact: true }))
  expect(screen.getByRole('heading', { name: title, level: 4 })).toBeVisible()
  expect(screen.getAllByText(title)).toHaveLength(1)
  expect(screen.queryByRole('heading', { name: `${section} 1` })).not.toBeInTheDocument()
  if (detail) expect(screen.getByText(detail)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Edit entry 1' }))
  expect(screen.getByRole('heading', { name: title, level: 4 })).toBeVisible()
})


it.each([
  ['Work Experience', 'workExperiences', 'Job Title', 'Company Name'],
  ['Education', 'educations', 'School / College', 'Degree'],
])('saves a valid sibling while an unchanged legacy %s entry is expanded', async (section, source, first, second) => {
  const legacy = { countryName: 'India' }
  useProfile.mockReturnValue({ profile: { ...profile, [source]: [legacy] }, setProfile })
  updateProfile.mockResolvedValue({ status: true, data: { ...profile, [source]: [legacy] } })
  render(<EditProfileContent />)
  fireEvent.click(screen.getByRole('button', { name: section, exact: true }))
  fireEvent.click(screen.getByRole('button', { name: /Add (work experience|education)/i }))
  fireEvent.change(screen.getByLabelText(first), { target: { value: 'Example title' } })
  fireEvent.change(screen.getByLabelText(second), { target: { value: 'Example detail' } })
  fireEvent.click(screen.getByRole('button', { name: 'Edit entry 1' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }))
  await waitFor(() => expect(updateProfile).toHaveBeenCalledTimes(1))
})
