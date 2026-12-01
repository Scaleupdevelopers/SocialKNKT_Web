import { useEffect, useRef } from 'react'
import { Picker } from 'emoji-mart'
import data from '@emoji-mart/data'

export default function ChatEmojiPicker({ onSelect }) {
  const host = useRef(null)
  const select = useRef(onSelect)
  useEffect(() => {
    select.current = onSelect
  }, [onSelect])
  useEffect(() => {
    const element = host.current
    const picker = new Picker({
      data,
      set: 'native',
      theme: 'dark',
      previewPosition: 'none',
      skinTonePosition: 'search',
      dynamicWidth: true,
      autoFocus: true,
      onEmojiSelect: ({ native }) => select.current(native),
    })
    element.appendChild(picker)
    return () => picker.remove()
  }, [])
  return <div className="chat-emoji-picker" ref={host} />
}
