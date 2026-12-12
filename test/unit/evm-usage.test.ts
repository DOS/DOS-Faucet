import assert from 'node:assert/strict'
import test from 'node:test'

import EVM from '../../vms/evm'

test('getFaucetUsage reports the percentage of the fixed mempool limit', () => {
    const usage = EVM.prototype.getFaucetUsage.call({ requestCount: 3 })

    assert.equal(usage, 20)
})

test('getGasPrice normalizes the Web3 v4 bigint response to the legacy string contract', async () => {
    const price = await EVM.prototype.getGasPrice.call({
        web3: { eth: { getGasPrice: async () => 42n } },
    })

    assert.equal(price, '42')
})
