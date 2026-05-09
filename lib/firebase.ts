// Firebase disabled for offline UI demo. Stubs preserve the original API
// (database, ref, onValue, set) so callers keep compiling without a real
// connection. Restore the real initializer to re-enable live data.

const app = null as unknown as never
const database = null as unknown as never

function ref(_db: unknown, _path?: string) {
  return { _path }
}

function onValue(
  _ref: unknown,
  _onNext: (snapshot: { val: () => unknown }) => void,
  _onError?: (error: Error) => void,
) {
  return () => {}
}

async function set(_ref: unknown, _value: unknown) {
  return
}

export { app, database, ref, onValue, set }
