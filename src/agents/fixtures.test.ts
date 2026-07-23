import { describe, expect, it } from 'vitest'

import { getFixtureForPlan, getFixtureForPrompt } from './fixtures'
import { activityRegistrationPlan, activityRegistrationPrompt } from '@/test-fixtures'

describe('reviewed development fixtures', () => {
  it('only resolves an exact reviewed prompt after whitespace normalization', () => {
    expect(getFixtureForPrompt(`  ${activityRegistrationPrompt}  `)?.plan.title).toBe('活动报名管理')
    expect(getFixtureForPrompt('帮我做一个相机租赁管理工具')).toBeNull()
  })

  it('requires a full approved plan match before returning a spec fixture', () => {
    expect(getFixtureForPlan(activityRegistrationPlan)?.spec.title).toBe('活动报名管理')
    expect(
      getFixtureForPlan({
        ...activityRegistrationPlan,
        themeIntent: { preset: 'playful', density: 'comfortable' },
      })?.spec.title,
    ).toBe('活动报名管理')
    expect(getFixtureForPlan({ ...activityRegistrationPlan, title: '任意标题' })).toBeNull()
  })
})
