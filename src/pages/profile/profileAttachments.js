import { getUserProfile, updateProfile } from '../../action/action'

export function attachmentUrls(value) {
  if (Array.isArray(value)) return value
  return value ? [value] : []
}

export async function writeAttachmentField(field, currentSession, resolveValue) {
  if (!currentSession()) return null
  const { data: latest } = await getUserProfile()
  if (!currentSession()) return null
  if (!latest || Array.isArray(latest)) throw new Error('Missing profile')
  const value = resolveValue(attachmentUrls(latest[field]))
  if (value === null) return latest
  const result = await updateProfile({ [field]: value })
  if (result.status !== true || !result.data) throw new Error('Update failed')
  return result.data
}

export function removeAttachmentUrl(latest, { url, occurrence = 1, count = 1 }, single) {
  const matches = latest.flatMap((file, index) => file === url ? [index] : [])
  if (matches.length < count) return null
  const target = matches[occurrence - 1]
  const remaining = latest.filter((_, index) => index !== target)
  if (!single) return remaining
  if (remaining.length > 1) throw new Error('legacy-resume-list')
  return remaining[0] ?? ''
}
