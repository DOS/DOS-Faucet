import axios from 'axios'
import configurations from './config.json'

export default axios.create({
    baseURL: import.meta.env.PROD ? configurations.apiBaseEndpointProduction : configurations.apiBaseEndpointDevelopment,
    timeout: configurations.apiTimeout,
})

export const config = {
    api: {
        sendToken: '/sendToken',
        getChainConfigs: '/getChainConfigs',
        getBalance: '/getBalance',
        faucetAddress: 'faucetAddress'
    },
    turnstileSiteKey: configurations.TURNSTILE.siteKey,
    banner: configurations.banner
}
