const totalSteps = 5

export function OnboardingProgress({ className, step }) {
  return (
    <div
      className={className}
      role="progressbar"
      aria-label="Onboarding progress"
      aria-valuemin={0}
      aria-valuemax={totalSteps}
      aria-valuenow={step}
      aria-valuetext={`Step ${step} of ${totalSteps}`}
    >
      <span style={{ width: `${(step * 100) / totalSteps}%` }} />
    </div>
  )
}
