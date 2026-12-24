const config = {
  baseUrl: '/',
  PRIVATE_POST_IMAGES: import.meta.env.VITE_PRIVATE_POST_IMAGES === 'true',
  API_URL: `${import.meta.env.VITE_API_URL || '/api'}/v1`,
}

export default config
