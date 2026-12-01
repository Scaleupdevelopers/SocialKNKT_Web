const options = [['Personal', 2], ['Professional', 1], ['Both', 3]]

export function connectionAcceptanceOptions(type) {
  if (type === 'personal') return [options[0]]
  if (type === 'professional') return [options[1]]
  return options
}
