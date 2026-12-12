const TURNSTILE_SITEVERIFY_ENDPOINT = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
const MAX_TURNSTILE_TOKEN_LENGTH = 2048
const TURNSTILE_TIMEOUT_MS = 5_000

type VerifyCaptchaOptions = {
    secret?: string
    action?: string
    hostnames?: string | string[]
    endpoint?: string
    timeoutMs?: number
}

type SiteverifyResponse = {
    success?: boolean
    action?: string
    hostname?: string
}

const normalizeHostnames = (hostnames?: string | string[]): string[] => {
    const values = Array.isArray(hostnames) ? hostnames : hostnames?.split(',')
    return (values || []).map((hostname) => hostname.trim().toLowerCase()).filter(Boolean)
}

export class VerifyCaptcha {
    private readonly secret?: string
    private readonly action?: string
    private readonly hostnames: string[]
    private readonly endpoint: string
    private readonly timeoutMs: number

    middleware = (req: any, res: any, next: () => void) => this.verifyCaptcha(req, res, next)

    constructor(options: VerifyCaptchaOptions) {
        this.secret = options.secret
        this.action = options.action
        this.hostnames = normalizeHostnames(options.hostnames)
        this.endpoint = options.endpoint || TURNSTILE_SITEVERIFY_ENDPOINT
        this.timeoutMs = options.timeoutMs || TURNSTILE_TIMEOUT_MS
    }

    static fromEnvironment(environment: NodeJS.ProcessEnv): VerifyCaptcha {
        return new VerifyCaptcha({
            secret: environment.TURNSTILE_SECRET,
            action: environment.TURNSTILE_ACTION,
            hostnames: environment.TURNSTILE_HOSTNAMES,
        })
    }

    private hasValidConfiguration(): boolean {
        return typeof this.secret === 'string' && this.secret.length > 0 &&
            typeof this.action === 'string' && this.action.length > 0 &&
            this.hostnames.length > 0
    }

    private async shouldAllow(token: unknown, remoteip: unknown): Promise<boolean> {
        if (!this.hasValidConfiguration() || typeof token !== 'string' || token.length === 0 || token.length > MAX_TURNSTILE_TOKEN_LENGTH) {
            return false
        }

        if (typeof remoteip !== 'string' || remoteip.length === 0) {
            return false
        }

        try {
            const response = await fetch(this.endpoint, {
                method: 'POST',
                headers: { 'content-type': 'application/x-www-form-urlencoded' },
                body: new URLSearchParams({
                    secret: this.secret!,
                    response: token,
                    remoteip,
                }),
                signal: AbortSignal.timeout(this.timeoutMs),
            })

            if (!response.ok) {
                return false
            }

            const data = await response.json() as SiteverifyResponse
            return data.success === true &&
                data.action === this.action &&
                typeof data.hostname === 'string' &&
                this.hostnames.includes(data.hostname.toLowerCase())
        } catch {
            return false
        }
    }

    async verifyCaptcha(req: any, res: any, next: () => void) {
        const remoteip = req?.headers?.['cf-connecting-ip'] || req?.ip
        if (await this.shouldAllow(req?.body?.token, remoteip)) {
            next()
            return
        }

        return res.status(400).send({ message: 'Captcha verification failed! Try solving below.' })
    }
}
