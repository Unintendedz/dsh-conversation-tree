import { AsyncLocalStorage } from 'node:async_hooks'

const branchScope = new AsyncLocalStorage()
const wrappers = new WeakMap()
// Public Cordis symbols.original identity, shared across package copies.
const originalService = Symbol.for('cordis.original')

/** Keep DSH's native session selection, excluding only its default-settings save. */
export async function withSessionModelSelection(ctx, operation) {
	const traced = ctx.get('agentDefaultModel')
	// Cordis creates fresh service/method proxies on reads. Compare and replace
	// the raw method, while ordinary calls retain their traced `this` receiver.
	const service = traced?.[originalService] ?? traced
	if (typeof service?.saveSelection !== 'function') {
		throw new Error('session-local model selection requires DSH agentDefaultModel.saveSelection')
	}
	let state = wrappers.get(service)
	if (state === undefined || service.saveSelection !== state.wrapper) {
		const original = service.saveSelection
		state = { original, users: 0, wrapper: undefined }
		state.wrapper = function (...args) {
			if (branchScope.getStore() === service) return Promise.resolve()
			return original.apply(this, args)
		}
		service.saveSelection = state.wrapper
		wrappers.set(service, state)
	}
	state.users++
	try {
		return await branchScope.run(service, operation)
	} finally {
		if (--state.users === 0) {
			// Another plugin may have wrapped the service while this RPC awaited.
			if (service.saveSelection === state.wrapper) service.saveSelection = state.original
			if (wrappers.get(service) === state) wrappers.delete(service)
		}
	}
}
