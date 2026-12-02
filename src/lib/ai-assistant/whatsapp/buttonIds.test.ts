import { describe, it, expect } from 'vitest'
import { buildButtonId, parseButtonId } from './buttonIds'

const ACTION_ID = '7d2c9a8e-4f1b-4c3d-9e6a-1b2c3d4e5f60'

describe('button ids', () => {
  it.each(['confirm', 'reject'] as const)('round-trips a %s decision', (decision) => {
    expect(parseButtonId(buildButtonId(decision, ACTION_ID))).toEqual({ decision, actionId: ACTION_ID })
  })

  it.each(['', 'confirm', `approve:${ACTION_ID}`, 'confirm:not-a-uuid', `confirm:${ACTION_ID}:extra`, `reject:${ACTION_ID.replace(/-/g, 'x')}`])(
    'rejects %j',
    (id) => {
      expect(parseButtonId(id)).toBeNull()
    },
  )
})
