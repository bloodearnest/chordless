import { expect } from '@open-wc/testing'
import { TeamError } from '../src/js/account/worker-call.ts'
import {
  errorMessage,
  failedWith,
  isForPeople,
  UserError,
  whatToSay,
} from '../src/js/utils/errors.ts'
import { transactionError } from '../src/js/utils/idb.ts'

const { describe, it } = window

describe('errorMessage', () => {
  it('is the message of an Error, or the text of anything else thrown', () => {
    expect(errorMessage(new Error('Drive said no'))).to.equal('Drive said no')
    expect(errorMessage('plain string')).to.equal('plain string')
    expect(errorMessage(null)).to.equal('null')
  })
})

describe('transactionError', () => {
  const failure = (error: Error | null) => ({ error }) as IDBTransaction

  it('is the error of the request that failed', () => {
    const request = { error: new Error('ConstraintError') } as IDBRequest
    const event = { target: request } as unknown as Event
    expect(transactionError(event, failure(null))).to.equal(request.error)
  })

  it('is the transaction’s own error when the event has no request error', () => {
    const own = new Error('aborted')
    expect(transactionError({ target: null } as unknown as Event, failure(own))).to.equal(own)
    expect(
      transactionError({ target: { error: null } } as unknown as Event, failure(own))
    ).to.equal(own)
  })
})

describe('what a person is told of an error', () => {
  const quiet = () => {
    const warn = console.warn
    console.warn = () => {}
    return () => {
      console.warn = warn
    }
  }

  it('is the error’s own words when they were written for the person', () => {
    expect(whatToSay(new UserError('Please provide a pad set name.'), 'Failed.')).to.equal(
      'Please provide a pad set name.'
    )
    expect(isForPeople(new UserError('x'))).to.equal(true)
  })

  it('is what failed, in words, for any other error, which is kept for the console', () => {
    const logged: unknown[][] = []
    const warn = console.warn
    console.warn = (...args: unknown[]) => void logged.push(args)
    try {
      const raw = new Error('Upload error: 403 Forbidden')
      expect(whatToSay(raw, "Couldn't save it.")).to.equal("Couldn't save it.")
      expect(logged).to.have.length(1)
      expect(logged[0][1]).to.equal(raw)
      expect(isForPeople(raw)).to.equal(false)
      expect(whatToSay('a string was thrown', "Couldn't save it.")).to.equal("Couldn't save it.")
    } finally {
      console.warn = warn
    }
  })

  it('is the Worker’s reason when it refused the request, and not when it failed itself', () => {
    const restore = quiet()
    try {
      expect(whatToSay(new TeamError('This invite is not valid', 404), 'Failed.')).to.equal(
        'This invite is not valid'
      )
      expect(whatToSay(new TeamError('Internal Server Error', 500), 'Failed.')).to.equal('Failed.')
    } finally {
      restore()
    }
  })

  it('says the reason after what failed when it was written for the person, and only what failed when not', () => {
    const restore = quiet()
    try {
      const withReason = 'Importing failed: Please provide a pad set name.'
      expect(
        failedWith(new UserError('Please provide a pad set name.'), withReason, 'Importing failed.')
      ).to.equal(withReason)
      expect(
        failedWith(new Error('disk full'), 'Importing failed: disk full', 'Importing failed.')
      ).to.equal('Importing failed.')
    } finally {
      restore()
    }
  })
})
