import { describe, expect, it } from 'vitest'

import { THEME_PREFERENCE_CHIPS, THEME_PREFERENCES } from './dashboard-lib'

describe('dashboard theme preferences', () => {
  it('exposes only explicit theme preferences instead of business templates', () => {
    expect(THEME_PREFERENCE_CHIPS.map((chip) => chip.label)).toEqual(['中性', '专业', '暖色', '活泼'])
    expect(THEME_PREFERENCE_CHIPS.map((chip) => chip.id)).toEqual([
      'neutral',
      'professional',
      'warm',
      'playful',
    ])
  })

  it('maps each visible theme choice to the matching PlannerInput theme preference', () => {
    expect(THEME_PREFERENCES).toEqual({
      neutral: { preset: 'neutral', density: 'comfortable' },
      professional: { preset: 'professional', density: 'comfortable' },
      warm: { preset: 'warm', density: 'comfortable' },
      playful: { preset: 'playful', density: 'comfortable' },
    })
  })
})
