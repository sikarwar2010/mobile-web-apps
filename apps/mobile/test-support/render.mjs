/** Renders components that return no host elements, so React needs only this much of a DOM. */
const noop = () => undefined
const document = { nodeType: 9, addEventListener: noop, removeEventListener: noop, activeElement: null }
globalThis.__DEV__ = false
globalThis.window ??= globalThis
globalThis.HTMLIFrameElement ??= class {}

// Query cache timers run for up to a day. They must not keep the test process open.
const realSetTimeout = globalThis.setTimeout
globalThis.setTimeout = (callback, ms, ...args) => {
  const timer = realSetTimeout(callback, ms, ...args)
  if (ms > 10_000) timer.unref()
  return timer
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export async function render(element) {
  const { createRoot } = await import("react-dom/client")
  const container = {
    nodeType: 1,
    nodeName: "DIV",
    tagName: "DIV",
    namespaceURI: "http://www.w3.org/1999/xhtml",
    ownerDocument: document,
    addEventListener: noop,
    removeEventListener: noop,
    textContent: "",
  }
  const root = createRoot(container)
  root.render(element)
  await sleep(20)
  return {
    unmount: async () => {
      root.unmount()
      await sleep(20)
    },
  }
}

/**
 * Runs `change`, then lets the app live for `ms`. Not React's `act`: that holds renders back until the wait is over,
 * which would hide the very request loops these tests look for.
 */
export async function settle(ms, change = noop) {
  await change()
  await sleep(ms)
}

/** Waits for a result whose moment depends on how busy the computer is. Returns either way; the test then asserts. */
export async function until(condition, limitMs = 5_000) {
  const end = Date.now() + limitMs
  while (!condition() && Date.now() < end) await sleep(10)
}
