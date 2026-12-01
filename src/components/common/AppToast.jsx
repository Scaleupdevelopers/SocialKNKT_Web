import { useEffect } from 'react'
import { ToastContainer, toast } from 'react-toastify'

import 'react-toastify/dist/ReactToastify.css'

const postSuccessKey = 'socialknkt.post-created'

export function reloadAfterPost() {
  sessionStorage.setItem(postSuccessKey, '1')
  window.location.reload()
}

export function AppToast() {
  useEffect(() => {
    if (sessionStorage.getItem(postSuccessKey) !== '1') return
    // Wait for the toast container to subscribe after the reload.
    const timer = window.setTimeout(() => {
      sessionStorage.removeItem(postSuccessKey)
      toast.success('Post created successfully.')
    }, 0)
    return () => window.clearTimeout(timer)
  }, [])

  return (
    <ToastContainer
      position="top-center"
      autoClose={2000}
      hideProgressBar
      newestOnTop
      closeOnClick
      pauseOnHover
      theme="dark"
      toastStyle={{
        textAlign: 'center',
      }}
    />
  )
}
