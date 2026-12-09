import config from './config'

const serverPath = config.API_URL
export const AUTH_STORAGE_KEY = 'socialknkt_auth'

// Unverified signup credentials stay in memory, never in URL/history or storage.
let pendingSignupSession = null
let signupVersion = 0
export const getPendingSignupVersion = () => signupVersion

export function rememberSignup(user, fallbackEmail = '') {
  signupVersion++
  pendingSignupSession = user?.token
    ? {
        token: user.token,
        user: {
          id: user.id,
          username: user.username,
          phone: user.phone,
          email: (user.email?.trim() || fallbackEmail).trim().toLowerCase(),
          image: user.image,
          bannerImage: user.banner_image,
        },
      }
    : null
}

export function consumeSignup(email) {
  const session = pendingSignupSession
  pendingSignupSession = null
  signupVersion++
  return session?.user.email === email ? session : null
}

export function readAuth() {
  try {
    return JSON.parse(localStorage.getItem(AUTH_STORAGE_KEY) || 'null')
  } catch {
    return null
  }
}

export const request = async (path, data, method, allowFailure = false, signal) => {
  const loginData = readAuth()
  const headers = { 'Content-Type': 'application/json' }

  if (loginData?.token) {
    headers.Authorization = `Bearer ${loginData.token}`
  }

  const requestOptions = { method, headers }

  if (method === 'GET') {
    const query = new URLSearchParams(data || {}).toString()
    path = query ? `${path}?${query}` : path
  } else if (data !== undefined) {
    requestOptions.body = JSON.stringify(data)
  }

  const controller = new AbortController()
  const abort = () => controller.abort()
  if (signal?.aborted) abort()
  else signal?.addEventListener('abort', abort, { once: true })
  const timeout = setTimeout(() => controller.abort(), 30000)
  requestOptions.signal = controller.signal
  try {
    let response
    try {
      response = await fetch(`${serverPath}/${path}`, requestOptions)
    } catch {
      throw new Error('Unable to connect. Check your connection and try again.')
    }
    const responseData = await response.json().catch(() => null)
    if (controller.signal.aborted) throw new Error('Request timed out. Please try again.')
    clearUnauthorizedSession(response.status, loginData)
    validateResponse(response, responseData, allowFailure)
    return responseData
  } finally {
    clearTimeout(timeout)
    signal?.removeEventListener('abort', abort)
  }
}

function clearUnauthorizedSession(status, loginData) {
  if (status === 401 && loginData?.token === readAuth()?.token) {
    localStorage.removeItem(AUTH_STORAGE_KEY)
    window.dispatchEvent(new Event('auth-change'))
  }
}

function validateResponse(response, responseData, allowFailure) {
  if (!response.ok || (responseData?.status === false && !allowFailure)) {
    throw responseError(response.status, responseData)
  }
  if (!responseData || typeof responseData !== 'object' || Array.isArray(responseData)) {
    throw new Error('Unexpected server response. Please try again.')
  }
}

function responseError(status, data) {
  const fallback = 'Unable to complete this request. Please try again.'
  const error = new Error(status >= 500 ? fallback : data?.message || fallback)
  if (typeof data?.code === 'string') error.code = data.code
  return error
}

export const postRequest = async (path, data) => request(path, data, 'POST')
export const putRequest = async (path, data) => request(path, data, 'PUT')
export const PatchRequest = async (path, data) => request(path, data, 'PATCH')
export const deleteRequest = async (path, data) => request(path, data, 'DELETE')
export const getRequest = async (path, data, signal) => request(path, data, 'GET', false, signal)
export const getRequestAllowFailure = async (path, data) => request(path, data, 'GET', true)

export const connectionsChanged = (detail) => window.dispatchEvent(new CustomEvent('connections-change', { detail }))

export function pendingConnection(profile, incoming) {
  if (incoming) return { id: incoming._id || incoming.id, outgoing: false }
  const accepted = [profile.personalConnection, profile.professionalConnection].filter(Boolean)
  if (profile.connectionId && !accepted.includes(profile.connectionId))
    return { id: profile.connectionId, outgoing: true }
  return null
}

export const entityId = (item) => item._id || item.id
export function mergeResults(current, next, getId = entityId) {
  const itemsById = new Map()

  for (const item of [...current, ...next]) {
    const id = getId(item)
    const key = id === undefined || id === null || id === '' ? item : id
    itemsById.set(key, item)
  }

  return [...itemsById.values()]
}
export const postLink = (id) =>
  `${window.location.origin}/home?${new URLSearchParams({ postId: id })}`
