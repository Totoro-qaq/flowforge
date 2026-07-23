import { activityRegistrationSpec } from './activity-registration'

export const tooManyFieldsSpec = {
  ...activityRegistrationSpec,
  entity: {
    ...activityRegistrationSpec.entity,
    fields: [
      ...activityRegistrationSpec.entity.fields,
      { id: 'email', label: '邮箱', type: 'text', required: false },
      { id: 'company', label: '公司', type: 'text', required: false },
      { id: 'city', label: '城市', type: 'text', required: false },
    ],
  },
}

export const duplicateFieldIdSpec = {
  ...activityRegistrationSpec,
  entity: {
    ...activityRegistrationSpec.entity,
    fields: [
      ...activityRegistrationSpec.entity.fields,
      { ...activityRegistrationSpec.entity.fields[0] },
    ],
  },
}

export const kanbanViewSpec = {
  ...activityRegistrationSpec,
  view: {
    ...activityRegistrationSpec.view,
    type: 'kanban',
  },
}

export const scriptInjectionSpec = {
  ...activityRegistrationSpec,
  title: '<script>alert(1)</script>',
}
