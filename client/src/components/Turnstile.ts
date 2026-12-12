export interface TurnstileApi {
    render: (container: HTMLElement, options: { sitekey: string, action: string, theme: 'dark' }) => string
    getResponse: (widgetId: string) => string
    reset: (widgetId: string) => void
    remove: (widgetId: string) => void
}

declare global {
    interface Window {
        turnstile?: TurnstileApi
        __dosFaucetTurnstileReady?: () => void
    }
}

const SCRIPT_ID = 'cloudflare-turnstile-script'
const ONLOAD_CALLBACK = '__dosFaucetTurnstileReady'
const SCRIPT_URL = `https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=${ONLOAD_CALLBACK}`
const LOAD_TIMEOUT_MS = 15_000
const ACTION = 'faucet-drip'

let scriptLoad: Promise<void> | undefined

function loadScript(): Promise<void> {
    if (window.turnstile) {
        return Promise.resolve()
    }

    if (scriptLoad) {
        return scriptLoad
    }

    scriptLoad = new Promise((resolve, reject) => {
        const existingScript = document.getElementById(SCRIPT_ID) as HTMLScriptElement | null
        const script = existingScript ?? document.createElement('script')
        const previousCallback = window[ONLOAD_CALLBACK]

        function cleanup() {
            globalThis.clearTimeout(timeout)
            script.removeEventListener('error', onScriptError)
            if (window[ONLOAD_CALLBACK] === onReady) {
                if (previousCallback) {
                    window[ONLOAD_CALLBACK] = previousCallback
                } else {
                    delete window[ONLOAD_CALLBACK]
                }
            }
        }

        function onReady() {
            cleanup()
            resolve()
        }

        function onScriptError() {
            cleanup()
            script.remove()
            scriptLoad = undefined
            reject(new Error('Unable to load Cloudflare Turnstile'))
        }

        const timeout = globalThis.setTimeout(() => {
            cleanup()
            script.remove()
            scriptLoad = undefined
            reject(new Error('Timed out loading Cloudflare Turnstile'))
        }, LOAD_TIMEOUT_MS)

        window[ONLOAD_CALLBACK] = onReady
        script.addEventListener('error', onScriptError, { once: true })

        if (!existingScript) {
            script.id = SCRIPT_ID
            script.src = SCRIPT_URL
            script.async = true
            document.head.appendChild(script)
        }
    })

    return scriptLoad
}

export default class Turnstile {
    private widgetId: string | undefined
    private removed = false

    constructor(private readonly siteKey: string) {}

    async mount(container: HTMLElement): Promise<void> {
        await loadScript()

        if (this.removed) {
            return
        }

        if (!window.turnstile) {
            throw new Error('Cloudflare Turnstile is unavailable')
        }

        this.widgetId = window.turnstile.render(container, {
            sitekey: this.siteKey,
            action: ACTION,
            theme: 'dark'
        })
    }

    getToken(): string {
        if (!window.turnstile || this.widgetId === undefined) {
            throw new Error('Cloudflare Turnstile is not ready')
        }

        return window.turnstile.getResponse(this.widgetId)
    }

    reset(): void {
        if (window.turnstile && this.widgetId !== undefined) {
            window.turnstile.reset(this.widgetId)
        }
    }

    remove(): void {
        this.removed = true
        if (window.turnstile && this.widgetId !== undefined) {
            window.turnstile.remove(this.widgetId)
            this.widgetId = undefined
        }
    }
}
