export interface DripRequestInput {
    address: string | null
    token: string
    chain: string
    erc20: string | undefined
    couponId: string
}

export function createDripRequest(input: DripRequestInput): DripRequestInput {
    if (!input.token.trim()) {
        throw new Error('Complete the security check before requesting funds.')
    }

    return input
}
