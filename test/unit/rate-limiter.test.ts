import assert from 'node:assert/strict'
import test from 'node:test'

import { CouponService } from '../../CouponService/couponService'
import { RateLimiter } from '../../middlewares/rateLimiter'

test('RateLimiter does not throw when req.body is undefined on /api/sendToken', async () => {
    let middleware: ((req: any, res: any, next: (err?: unknown) => void) => void) | undefined
    const fakeApp = {
        set: () => {},
        use: (_path: string, fn: (req: any, res: any, next: (err?: unknown) => void) => void) => {
            middleware = fn
        },
    }
    const couponService = new CouponService({ IS_ENABLED: false, MAX_LIMIT_CAP: 0 })

    new RateLimiter(
        fakeApp,
        [{ ID: 'DOS', RATELIMIT: { MAX_LIMIT: 5, WINDOW_SIZE: 60 } }],
        'ip',
        couponService,
        () => '127.0.0.1',
    )

    assert.ok(middleware)

    const headers: Record<string, unknown> = {}
    const req = {
        headers: { 'cf-connecting-ip': '127.0.0.1' },
        ip: '127.0.0.1',
        body: undefined,
    }
    const res = {
        setHeader: (k: string, v: unknown) => {
            headers[k] = v
        },
        getHeader: (k: string) => headers[k],
        status: () => res,
        send: () => res,
        on: () => {},
        once: () => {},
    }

    const nextErr = await new Promise<unknown>((resolve, reject) => {
        try {
            middleware!(req, res, (err?: unknown) => resolve(err))
        } catch (error) {
            reject(error)
        }
    })
    assert.equal(nextErr, undefined)
})
