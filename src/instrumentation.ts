import { reportFailure } from './tb-monitor'

export function register() {}
export function onRequestError(error: unknown) {
  void reportFailure(error, 'server')
}
