// The Pages hostname is an alternative public entry point for the same Worker.
// Forward the original request over a service binding, with no second set of keys.
export default {
  fetch(request, env) {
    return env.GATHER.fetch(request)
  },
}
