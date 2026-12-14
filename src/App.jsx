import { useState } from 'react'
import { addPeople, useLiveCount } from './liveCount.js'

const QUICK_AMOUNTS = [1, 2, 3, 4, 5, 10]
const MAX_CUSTOM_DIGITS = 5

function statusText(status, waiting) {
  if (status === 'loading') return 'Loading…'
  if (status === 'live') return 'Live'
  if (status === 'saving') return 'Saving…'
  return waiting > 0
    ? `${waiting} not saved yet, retrying…`
    : 'No connection, retrying…'
}

export default function App() {
  const { count, status, waiting } = useLiveCount()
  const [custom, setCustom] = useState('')

  const customAmount = Number(custom)
  const countText = count === null ? '–' : count.toLocaleString()

  function addCustom(event) {
    event.preventDefault()
    if (customAmount === 0) return
    addPeople(customAmount)
    setCustom('')
  }

  return (
    <main className="app">
      <header className="total">
        <h1 className="total-label">Number of people today</h1>
        <output
          className="total-count"
          style={{ '--chars': Math.max(countText.length, 3) }}
        >
          {countText}
        </output>
        <p className="sync" data-status={status}>
          {statusText(status, waiting)}
        </p>
      </header>

      <section className="controls" aria-label="Add people">
        <div className="quick">
          {QUICK_AMOUNTS.map((amount) => (
            <button
              key={amount}
              type="button"
              aria-label={`Add ${amount}`}
              onClick={() => addPeople(amount)}
            >
              {amount}
            </button>
          ))}
        </div>

        <form className="custom" onSubmit={addCustom}>
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            enterKeyHint="done"
            autoComplete="off"
            aria-label="Custom number of people"
            placeholder="Custom number"
            value={custom}
            onChange={(event) =>
              setCustom(
                event.target.value
                  .replace(/[^0-9]/g, '')
                  .slice(0, MAX_CUSTOM_DIGITS),
              )
            }
          />
          <button type="submit" disabled={customAmount === 0}>
            Add
          </button>
        </form>
      </section>
    </main>
  )
}
