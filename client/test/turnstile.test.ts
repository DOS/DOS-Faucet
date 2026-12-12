import assert from 'node:assert/strict'
import test from 'node:test'

import Turnstile from '../src/components/Turnstile'
import { isExpectedCancellation, reportUnexpectedRequestError } from '../src/requestErrors'
import { createDripRequest } from '../src/dripRequest'

const TURNSTILE_SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=__dosFaucetTurnstileReady'
const TURNSTILE_ONLOAD_CALLBACK = '__dosFaucetTurnstileReady'

class FakeScript {
    id = ''
    src = ''
    async = false
    removed = false
    private listeners = new Map<string, (() => void)[]>()

    addEventListener(event: string, listener: () => void): void {
        this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener])
    }

    removeEventListener(event: string, listener: () => void): void {
        this.listeners.set(event, (this.listeners.get(event) ?? []).filter((candidate) => candidate !== listener))
    }

    listenerCount(event: string): number {
        return this.listeners.get(event)?.length ?? 0
    }

    dispatch(event: string): void {
        for (const listener of this.listeners.get(event) ?? []) {
            listener()
        }
    }

    remove(): void {
        this.removed = true
    }
}

class FakeDocument {
    readonly scripts: FakeScript[] = []
    readonly head = {
        appendChild: (script: FakeScript) => {
            this.scripts.push(script)
            return script
        }
    }

    createElement(tagName: string): FakeScript {
        assert.equal(tagName, 'script')
        return new FakeScript()
    }

    getElementById(id: string): FakeScript | null {
        return this.scripts.find((script) => script.id === id) ?? null
    }
}

test('times out when the official Turnstile readiness callback never arrives', async () => {
    const fakeDocument = new FakeDocument()
    const globalScope = globalThis as typeof globalThis & { document: FakeDocument, window: any }
    const originalDocument = globalScope.document
    const originalWindow = globalScope.window
    const originalSetTimeout = globalThis.setTimeout
    const originalClearTimeout = globalThis.clearTimeout
    let timeoutHandler: (() => void) | undefined
    globalScope.document = fakeDocument
    globalScope.window = {}
    globalThis.setTimeout = ((handler: () => void) => {
        timeoutHandler = handler
        return 1
    }) as typeof setTimeout
    globalThis.clearTimeout = (() => undefined) as typeof clearTimeout

    try {
        const mount = new Turnstile('public-sitekey').mount({} as HTMLElement)
        assert.ok(timeoutHandler)
        timeoutHandler()
        await assert.rejects(mount, { message: 'Timed out loading Cloudflare Turnstile' })
        assert.equal(fakeDocument.scripts[0].removed, true)
        assert.equal(fakeDocument.scripts[0].listenerCount('error'), 0)
        assert.equal(globalScope.window[TURNSTILE_ONLOAD_CALLBACK], undefined)
    } finally {
        globalScope.document = originalDocument
        globalScope.window = originalWindow
        globalThis.setTimeout = originalSetTimeout
        globalThis.clearTimeout = originalClearTimeout
    }
})

test('rejects script errors and cleans up the failed readiness registration', async () => {
    const fakeDocument = new FakeDocument()
    const globalScope = globalThis as typeof globalThis & { document: FakeDocument, window: any }
    const originalDocument = globalScope.document
    const originalWindow = globalScope.window
    globalScope.document = fakeDocument
    globalScope.window = {}

    try {
        const mount = new Turnstile('public-sitekey').mount({} as HTMLElement)
        fakeDocument.scripts[0].dispatch('error')

        await assert.rejects(mount, { message: 'Unable to load Cloudflare Turnstile' })
        assert.equal(fakeDocument.scripts[0].removed, true)
        assert.equal(fakeDocument.scripts[0].listenerCount('error'), 0)
        assert.equal(globalScope.window[TURNSTILE_ONLOAD_CALLBACK], undefined)
    } finally {
        globalScope.document = originalDocument
        globalScope.window = originalWindow
    }
})

test('loads one script and waits for the official callback before managed widgets render', async () => {
    const fakeDocument = new FakeDocument()
    const globalScope = globalThis as typeof globalThis & { document: FakeDocument, window: any }
    const originalDocument = globalScope.document
    const originalWindow = globalScope.window
    globalScope.document = fakeDocument
    globalScope.window = {}

    try {
        const renders: Array<{ container: unknown, options: unknown }> = []
        const firstWidget = new Turnstile('public-sitekey')
        const secondWidget = new Turnstile('public-sitekey')
        const firstContainer = {}
        const secondContainer = {}
        let settlement = 'pending'
        const firstMount = firstWidget.mount(firstContainer as HTMLElement).then(
            () => { settlement = 'resolved' },
            () => { settlement = 'rejected' }
        )
        const secondMount = secondWidget.mount(secondContainer as HTMLElement)

        assert.equal(fakeDocument.scripts.length, 1)
        assert.equal(fakeDocument.scripts[0].src, TURNSTILE_SCRIPT_URL)

        fakeDocument.scripts[0].dispatch('load')
        await new Promise<void>((resolve) => setImmediate(resolve))
        assert.equal(settlement, 'pending')

        globalScope.window.turnstile = {
            render: (container: unknown, options: unknown) => {
                renders.push({ container, options })
                return `widget-${renders.length}`
            },
            getResponse: () => '',
            reset: () => undefined,
            remove: () => undefined
        }
        globalScope.window[TURNSTILE_ONLOAD_CALLBACK]()
        await Promise.all([firstMount, secondMount])

        assert.equal(settlement, 'resolved')
        assert.equal(globalScope.window[TURNSTILE_ONLOAD_CALLBACK], undefined)
        assert.equal(fakeDocument.scripts[0].listenerCount('error'), 0)
        assert.deepEqual(renders, [
            {
                container: firstContainer,
                options: { sitekey: 'public-sitekey', action: 'faucet-drip', theme: 'dark' }
            },
            {
                container: secondContainer,
                options: { sitekey: 'public-sitekey', action: 'faucet-drip', theme: 'dark' }
            }
        ])
    } finally {
        globalScope.document = originalDocument
        globalScope.window = originalWindow
    }
})

test('retrieves, resets, and removes its rendered Turnstile widget', async () => {
    const globalScope = globalThis as typeof globalThis & { window: any }
    const originalWindow = globalScope.window
    const tokenCalls: string[] = []
    const resetCalls: string[] = []
    const removeCalls: string[] = []
    globalScope.window = {
        turnstile: {
        render: () => 'widget-1',
        getResponse: (widgetId: string) => {
            tokenCalls.push(widgetId)
            return 'turnstile-token'
        },
        reset: (widgetId: string) => resetCalls.push(widgetId),
        remove: (widgetId: string) => removeCalls.push(widgetId)
        }
    }

    try {
        const widget = new Turnstile('public-sitekey')
        await widget.mount({} as HTMLElement)

        assert.equal(widget.getToken(), 'turnstile-token')
        widget.reset()
        widget.remove()

        assert.deepEqual(tokenCalls, ['widget-1'])
        assert.deepEqual(resetCalls, ['widget-1'])
        assert.deepEqual(removeCalls, ['widget-1'])
    } finally {
        globalScope.window = originalWindow
    }
})

test('does not render after cleanup happens while the script is still loading', async () => {
    const globalScope = globalThis as typeof globalThis & { window: any }
    const originalWindow = globalScope.window
    const renders: unknown[] = []
    globalScope.window = {}

    try {
        const widget = new Turnstile('public-sitekey')
        const mount = widget.mount({} as HTMLElement)
        widget.remove()
        globalScope.window.turnstile = {
            render: (container: unknown) => {
                renders.push(container)
                return 'widget-1'
            },
            getResponse: () => '',
            reset: () => undefined,
            remove: () => undefined
        }

        await mount
        assert.deepEqual(renders, [])
    } finally {
        globalScope.window = originalWindow
    }
})

test('keeps expected request cancellation silent while reporting real request failures', () => {
    const reports: unknown[][] = []
    const reporter = (...args: unknown[]) => reports.push(args)

    assert.equal(isExpectedCancellation({ code: 'ERR_CANCELED' }), true)
    assert.equal(isExpectedCancellation({ name: 'CanceledError' }), true)
    assert.equal(reportUnexpectedRequestError({ code: 'ERR_CANCELED' }, reporter), false)
    assert.equal(reportUnexpectedRequestError(new Error('network unavailable'), reporter), true)
    assert.deepEqual(reports, [['Faucet request failed', new Error('network unavailable')]])
})

test('sends the Turnstile response as token and blocks an empty response', () => {
    assert.deepEqual(createDripRequest({
        address: '0x310Bc061214ee89aF5CfB28a6ebF96c5436fa3CD',
        token: 'turnstile-token',
        chain: 'DOS',
        erc20: undefined,
        couponId: 'coupon-123'
    }), {
        address: '0x310Bc061214ee89aF5CfB28a6ebF96c5436fa3CD',
        token: 'turnstile-token',
        chain: 'DOS',
        erc20: undefined,
        couponId: 'coupon-123'
    })

    assert.throws(
        () => createDripRequest({
            address: '0x310Bc061214ee89aF5CfB28a6ebF96c5436fa3CD',
            token: '',
            chain: 'DOS',
            erc20: undefined,
            couponId: ''
        }),
        { message: 'Complete the security check before requesting funds.' }
    )
})
