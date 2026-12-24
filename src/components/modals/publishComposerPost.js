import config from '../../utils/config'
import { createPost, uploadFile, uploadPrivatePostImage } from '../../action/action'
import { readAuth } from '../../utils/helper'
import { createPdfThumbnail } from '../../utils/pdfThumbnail'

const postTypes = { Professional: 1, Personal: 2, Both: 3 }

export function hasComposerContent(description, file, link) {
  return Boolean(description.trim() || file || link.trim())
}

export async function publishComposerPost({ profileType, description, file, link, videoType }) {
  const token = readAuth()?.token
  const attachment = await uploadComposerMedia(file, link)
  const payload = {
    postType: postTypes[profileType] ?? postTypes.Both,
    description,
    mediaType: composerMediaType(file, link, videoType),
    ...attachment,
  }
  if (token !== readAuth()?.token) return null
  await createPost(payload)
  return token === readAuth()?.token ? payload : null
}

async function uploadComposerMedia(file, link) {
  if (link.trim()) return { media: link.trim(), thumbnail: link.trim() }
  if (!file) return {}

  if (config.PRIVATE_POST_IMAGES && file.type.startsWith('image/')) {
    return { media: await uploadPrivatePostImage(file) }
  }

  const media = await uploadFile(file)
  const extension = file.name.split('.').pop().toLowerCase()
  if (file.type !== 'application/pdf' && extension !== 'pdf') return { media }

  const thumbnailBlob = await createPdfThumbnail(file)
  const thumbnail = await uploadFile(thumbnailBlob, 'png', 'image/png')
  return { media, thumbnail }
}

function composerMediaType(file, link, videoType) {
  if (link.trim()) return 'link'
  if (!file) return undefined
  if (file.type.startsWith('video/')) return videoType
  return file.type.startsWith('image/') ? 'image' : 'document'
}
