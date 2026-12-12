import assert from 'node:assert/strict'
import http from 'node:http'
import test from 'node:test'

import { VerifyCaptcha } from '../../middlewares/verifyCaptcha'

type SiteverifyResponse = {
    statusCode?: number
    body?: Record<string, unknown>
    delayMs?: number
}

const startSiteverifyServer = async (response: SiteverifyResponse) => {
    let requestUrl = ''
    let requestBody = ''
    const server = http.createServer(async (req, res) => {
        requestUrl = req.url || ''
        for await (const chunk of req) {
            requestBody += chunk
        }

        if (response.delayMs) {
            await new Promise((resolve) => setTimeout(resolve, response.delayMs))
        }

        res.writeHead(response.statusCode ?? 200, { 'content-type': 'application/json' })
        res.end(JSON.stringify(response.body ?? {}))
    })

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    assert.ok(address && typeof address !== 'string')

    return {
        endpoint: `http://127.0.0.1:${address.port}/siteverify`,
        getRequest: () => ({ requestUrl, requestBody }),
        close: () => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())),
    }
}

const runMiddleware = async (captcha: VerifyCaptcha, token?: string, headers: Record<string, string> = {}) => {
    let statusCode: number | undefined
    let response: unknown
    let nextCalled = false
    const res = {
        status(code: number) {
            statusCode = code
            return this
        },
        send(body: unknown) {
            response = body
            return this
        },
    }

    await captcha.middleware({ body: { token }, headers, ip: '198.51.100.7' }, res, () => {
        nextCalled = true
    })

    return { nextCalled, response, statusCode }
}

const createCaptcha = (endpoint: string, timeoutMs = 100) => new VerifyCaptcha({
    secret: 'test-secret',
    action: 'faucet-drip',
    hostnames: ['faucet.doschain.com'],
    endpoint,
    timeoutMs,
})

test('rejects a missing Turnstile token without calling the verifier', async () => {
    const captcha = createCaptcha('http://127.0.0.1:1/siteverify')

    const result = await runMiddleware(captcha)

    assert.equal(result.nextCalled, false)
    assert.equal(result.statusCode, 400)
    assert.deepEqual(result.response, { message: 'Captcha verification failed! Try solving below.' })
})

test('rejects when the required Turnstile server configuration is missing', async () => {
    const captcha = new VerifyCaptcha({
        action: 'faucet-drip',
        hostnames: 'faucet.doschain.com',
        endpoint: 'http://127.0.0.1:1/siteverify',
    })

    const result = await runMiddleware(captcha, 'valid-token')

    assert.equal(result.nextCalled, false)
    assert.equal(result.statusCode, 400)
})

test('rejects when TURNSTILE_ACTION is missing from the server environment', async () => {
    const fromEnvironment = (VerifyCaptcha as typeof VerifyCaptcha & {
        fromEnvironment?: (environment: NodeJS.ProcessEnv) => VerifyCaptcha
    }).fromEnvironment
    assert.ok(fromEnvironment)

    const captcha = fromEnvironment({
        TURNSTILE_SECRET: 'test-secret',
        TURNSTILE_HOSTNAMES: 'faucet.doschain.com',
    })
    const result = await runMiddleware(captcha, 'valid-token')

    assert.equal(result.nextCalled, false)
    assert.equal(result.statusCode, 400)
})

test('rejects a Turnstile token longer than 2048 characters', async () => {
    const captcha = createCaptcha('http://127.0.0.1:1/siteverify')

    const result = await runMiddleware(captcha, 'x'.repeat(2049))

    assert.equal(result.nextCalled, false)
    assert.equal(result.statusCode, 400)
})

test('rejects a verifier failure response', async () => {
    const siteverify = await startSiteverifyServer({ body: { success: false } })
    try {
        const result = await runMiddleware(createCaptcha(siteverify.endpoint), 'valid-token')

        assert.equal(result.nextCalled, false)
        assert.equal(result.statusCode, 400)
    } finally {
        await siteverify.close()
    }
})

test('rejects a Turnstile response with a different action', async () => {
    const siteverify = await startSiteverifyServer({ body: {
        success: true,
        action: 'different-action',
        hostname: 'faucet.doschain.com',
    } })
    try {
        const result = await runMiddleware(createCaptcha(siteverify.endpoint), 'valid-token')

        assert.equal(result.nextCalled, false)
        assert.equal(result.statusCode, 400)
    } finally {
        await siteverify.close()
    }
})

test('rejects a Turnstile response from a hostname outside the allowlist', async () => {
    const siteverify = await startSiteverifyServer({ body: {
        success: true,
        action: 'faucet-drip',
        hostname: 'untrusted.example',
    } })
    try {
        const result = await runMiddleware(createCaptcha(siteverify.endpoint), 'valid-token')

        assert.equal(result.nextCalled, false)
        assert.equal(result.statusCode, 400)
    } finally {
        await siteverify.close()
    }
})

test('rejects when Turnstile verification times out', async () => {
    const siteverify = await startSiteverifyServer({
        body: { success: true, action: 'faucet-drip', hostname: 'faucet.doschain.com' },
        delayMs: 200,
    })
    try {
        const result = await runMiddleware(createCaptcha(siteverify.endpoint, 20), 'valid-token')

        assert.equal(result.nextCalled, false)
        assert.equal(result.statusCode, 400)
    } finally {
        await siteverify.close()
    }
})

test('accepts a valid Turnstile response and sends the client IP in the form body', async () => {
    const siteverify = await startSiteverifyServer({ body: {
        success: true,
        action: 'faucet-drip',
        hostname: 'faucet.doschain.com',
    } })
    try {
        const result = await runMiddleware(
            createCaptcha(siteverify.endpoint),
            'valid-token',
            { 'cf-connecting-ip': '203.0.113.11' },
        )

        assert.equal(result.nextCalled, true)
        assert.equal(result.statusCode, undefined)
        assert.equal(siteverify.getRequest().requestUrl, '/siteverify')
        assert.equal(
            siteverify.getRequest().requestBody,
            'secret=test-secret&response=valid-token&remoteip=203.0.113.11',
        )
    } finally {
        await siteverify.close()
    }
})
