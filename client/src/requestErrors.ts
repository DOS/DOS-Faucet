import axios from 'axios'

export function isExpectedCancellation(error: unknown): boolean {
    return axios.isCancel(error)
        || (typeof error === 'object' && error !== null && (
            (error as { code?: unknown }).code === 'ERR_CANCELED'
            || (error as { name?: unknown }).name === 'CanceledError'
        ))
}

export function reportUnexpectedRequestError(
    error: unknown,
    reporter: (...args: unknown[]) => void = console.error
): boolean {
    if (isExpectedCancellation(error)) {
        return false
    }

    reporter('Faucet request failed', error)
    return true
}
