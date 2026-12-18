import { useEffect, useId, useRef, useState } from 'react'
import { getCountries, getStates, getCities } from '../../../action/action'

function useOptions(load, dependencies) {
  const [state, setState] = useState({ data: [], loading: true, error: false })
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let active = true
    setState({ data: [], loading: true, error: false })
    load()
      .then((response) => {
        if (active) setState({ data: response.data || [], loading: false, error: false })
      })
      .catch(() => {
        if (active) setState({ data: [], loading: false, error: true })
      })
    return () => {
      active = false
    }
    // Dependencies identify the geographic parent; ignore stale requests.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...dependencies, retry])
  return { ...state, retry: () => setRetry((value) => value + 1) }
}

function LocationSelect({ label, value, name, options, disabled, onChange, error }) {
  const items = options.data.map((item) => ({ value: String(item.id), label: item.name }))
  return (
    <div className="profile-location-field">
      <ProfileDropdown label={label} value={value} savedLabel={name} options={items}
        disabled={disabled} error={error} loading={options.loading} onChange={onChange} />
      {options.error && (
        <span role="alert">
          Unable to load {label.toLowerCase()}.{' '}
          <button type="button" onClick={options.retry}>Retry {label.toLowerCase()}</button>
        </span>
      )}
    </div>
  )
}

export function ProfileDropdown({ label, value, savedLabel, options, disabled, loading = false, onChange, invalid, error }) {
  const id = useId()
  const root = useRef(null)
  const trigger = useRef(null)
  const [open, setOpen] = useState(false)
  const [activeValue, setActiveValue] = useState('')
  const { items, display } = dropdownChoices(label, value, savedLabel, options)
  const active = Math.max(0, items.findIndex((item) => String(item.value) === String(activeValue)))
  const setActive = (index) => setActiveValue(items[index].value)

  useEffect(() => {
    const close = (event) => {
      if (!root.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [])
  useEffect(() => {
    if (disabled) setOpen(false)
  }, [disabled])
  useEffect(() => {
    if (open) root.current?.querySelector('[data-active="true"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [open, active, loading])

  const choose = (option) => {
    if (String(option.value) !== String(value || '')) onChange(option.value)
    setOpen(false)
    trigger.current?.focus()
  }
  const show = () => {
    setActiveValue(String(value || ''))
    setOpen(true)
  }
  const keyDown = (event) => {
    if (['Escape', 'Tab'].includes(event.key)) {
      setOpen(false)
      if (event.key === 'Escape') event.preventDefault()
      return
    }
    const positions = { ArrowDown: Math.min(active + 1, items.length - 1), ArrowUp: Math.max(active - 1, 0), Home: 0, End: items.length - 1 }
    if (event.key in positions) {
      event.preventDefault()
      if (!open) show()
      else if (!loading) setActive(positions[event.key])
      return
    }
    if (['Enter', ' '].includes(event.key)) {
      event.preventDefault()
      if (!open) show()
      else if (!loading) choose(items[Math.min(active, items.length - 1)])
      return
    }
    focusMatchingOption(event.key, items, setActive, setOpen, loading)
  }
  return (
    <div className="profile-dropdown" ref={root}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false) }}>
      <span id={`${id}-label`} className="profile-dropdown-label">{label}</span>
      <button ref={trigger} type="button" role="combobox" aria-labelledby={`${id}-label`}
        aria-expanded={open && !disabled} aria-controls={`${id}-list`} aria-haspopup="listbox"
        aria-busy={loading} aria-invalid={Boolean(error || invalid) || undefined} aria-describedby={error ? `${id}-error` : undefined}
        aria-activedescendant={open && !loading ? `${id}-option-${Math.min(active, items.length - 1)}` : undefined}
        disabled={disabled} className="profile-dropdown-trigger"
        onClick={() => open ? setOpen(false) : show()} onKeyDown={keyDown}>
        <span>{display}</span><img src="/assets/logo_icons/dropdownHeader.svg" alt="" />
      </button>
      {error && <small id={`${id}-error`} className="profile-field-error" role="alert">{error}</small>}
      <DropdownMenu open={open} disabled={disabled} loading={loading} id={id} label={label}
        items={items} active={active} value={value} choose={choose} setActive={setActive} />
    </div>
  )
}

function dropdownChoices(label, value, savedLabel, options) {
  const selected = options.find((option) => String(option.value) === String(value))
  const placeholder = `Select ${label.toLowerCase()}`
  const items = [{ value: '', label: placeholder }, ...options]
  if (value && !selected) items.push({ value: String(value), label: savedLabel || String(value) })
  const display = value ? selected?.label || savedLabel || String(value) : placeholder
  return { items, display }
}

function focusMatchingOption(key, items, setActive, setOpen, loading) {
  if (loading || key.length !== 1) return
  const index = items.findIndex((item) => item.label.toLowerCase().startsWith(key.toLowerCase()))
  if (index >= 0) {
    setActive(index)
    setOpen(true)
  }
}

function DropdownMenu({ open, disabled, loading, id, label, items, active, value, choose, setActive }) {
  if (!open || disabled) return null
  return (
    <div id={`${id}-list`} role="listbox" aria-labelledby={`${id}-label`} className="profile-dropdown-menu">
      {loading ? <div role="status" className="profile-dropdown-loading">Loading {label.toLowerCase()}…</div> : items.map((option, index) => (
        <button key={option.value} id={`${id}-option-${index}`} type="button" role="option" tabIndex={-1}
          aria-selected={String(option.value) === String(value || '')} data-active={index === active}
          onPointerDown={(event) => event.preventDefault()} onMouseMove={() => setActive(index)}
          onClick={() => choose(option)}>{option.label}</button>
      ))}
    </div>
  )
}

export function LocationFields({ value, onChange, errors = {} }) {
  const countries = useOptions(getCountries, [])
  const states = useOptions(
    () =>
      value.countryId
        ? getStates({ countryId: value.countryId })
        : Promise.resolve({ data: [] }),
    [value.countryId],
  )
  const cities = useOptions(
    () =>
      value.stateId
        ? getCities({ countryId: value.countryId, stateId: value.stateId })
        : Promise.resolve({ data: [] }),
    [value.countryId, value.stateId],
  )
  return (
    <>
      <LocationSelect
        label="Country"
        error={errors.countryId}
        value={value.countryId}
        name={value.countryName}
        options={countries}
        onChange={(countryId) =>
          onChange({
            ...value,
            countryId,
            countryName:
              countries.data.find((item) => String(item.id) === countryId)?.name || '',
            stateId: '',
            cityId: '',
            stateName: '',
            cityName: '',
          })
        }
      />
      <LocationSelect
        label="State"
        error={errors.stateId}
        value={value.stateId}
        name={value.stateName}
        options={states}
        disabled={!value.countryId}
        onChange={(stateId) =>
          onChange({
            ...value,
            stateId,
            stateName: states.data.find((item) => String(item.id) === stateId)?.name || '',
            cityId: '',
            cityName: '',
          })
        }
      />
      <LocationSelect
        label="City"
        error={errors.cityId}
        value={value.cityId}
        name={value.cityName}
        options={cities}
        disabled={!value.stateId}
        onChange={(cityId) =>
          onChange({
            ...value,
            cityId,
            cityName: cities.data.find((item) => String(item.id) === cityId)?.name || '',
          })
        }
      />
    </>
  )
}
