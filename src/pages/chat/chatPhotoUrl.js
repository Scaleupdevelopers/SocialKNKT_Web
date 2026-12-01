// The upload signer returns a random object key. Only embed photos from our media origin.
const mediaOrigin = import.meta.env.VITE_CHAT_MEDIA_ORIGIN || 'https://socialknkt-dev-buck.s3-accelerate.amazonaws.com'
const photoKey = /^\/[a-f0-9]{32}\.(?:jpg|jpeg|png|webp)$/i

export function isChatPhoto(text) {
  if (typeof text !== 'string' || !text.startsWith(mediaOrigin + '/')) return false
  return photoKey.test(text.slice(mediaOrigin.length))
}
