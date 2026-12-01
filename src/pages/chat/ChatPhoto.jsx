import { useRef, useState } from 'react'
import { isChatPhoto } from './chatPhotoUrl.js'
import { photoFormats } from './usePhotoDraft'

export function ChatMessageBody({ text }) {
  const [failed, setFailed] = useState('')
  if (!isChatPhoto(text)) return <p>{typeof text === 'string' ? text : 'Unsupported message'}</p>
  return (
    <a href={text} target="_blank" rel="noopener noreferrer" aria-label="Open shared photo">
      {failed === text ? 'Open photo' : (
        <img className="chat-photo" src={text} alt="Shared photo" onError={() => setFailed(text)} />
      )}
    </a>
  )
}

export function ChatPhotoAttachment({ disabled, onSelect }) {
  const picker = useRef(null)
  return (
    <>
      <input hidden ref={picker} type="file" accept={Object.keys(photoFormats).join(',')}
        aria-label="Choose photo file" onChange={event => {
          onSelect(event.target.files[0])
          event.target.value = ''
        }} />
      <button type="button" className="chat-icon-button" aria-label="Attach photo"
        disabled={disabled} onClick={() => picker.current.click()}>
        <img src="/assets/logo_icons/chat-add.svg" alt="" />
      </button>
    </>
  )
}
