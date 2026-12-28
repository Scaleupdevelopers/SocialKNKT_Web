const options = [
  { label: 'Personal', status: 2, description: 'See each other’s Personal posts.' },
  { label: 'Professional', status: 1, description: 'See each other’s Professional posts.' },
  { label: 'Both', status: 3, description: 'See each other’s Personal and Professional posts.' },
]

export function connectionAcceptanceOptions(type) {
  if (type === 'personal') return [options[0]]
  if (type === 'professional') return [options[1]]
  return options
}
