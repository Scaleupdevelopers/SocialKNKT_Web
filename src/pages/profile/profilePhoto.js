import { uploadFile } from '../../action/action'

const formats = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }

export const profilePhotoAccept = Object.keys(formats).join(',')
export const invalidProfilePhoto = 'Choose a JPG, PNG or WebP profile photo.'

export function isProfilePhoto(file) {
  return Object.hasOwn(formats, file.type)
}

export function uploadProfilePhoto(file) {
  return uploadFile(file, formats[file.type])
}
