import { describe, expect, it } from 'vitest'

import {
  THEME_PREFERENCE_CHIPS,
  THEME_PREFERENCES,
  createNewProjectComposerState,
  isNewProjectActionDisabled,
} from './dashboard-lib'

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

describe('dashboard new project action', () => {
  it('resets the composer to a clean draft with the default theme', () => {
    expect(createNewProjectComposerState()).toEqual({
      prompt: '',
      inputError: null,
      selectedTheme: THEME_PREFERENCE_CHIPS[0].id,
    })
  })

  it('is disabled while projects are loading or a project is being created', () => {
    expect(isNewProjectActionDisabled({ creating: false, loading: true })).toBe(true)
    expect(isNewProjectActionDisabled({ creating: true, loading: false })).toBe(true)
    expect(isNewProjectActionDisabled({ creating: false, loading: false })).toBe(false)
  })
})
