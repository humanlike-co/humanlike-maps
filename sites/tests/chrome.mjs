// One headless Chrome of our own (own empty profile, never the user's browser). On Linux it draws without a graphics card.
import puppeteer from 'puppeteer-core'
const mac = process.platform === 'darwin'
export const launch = (extra = []) => puppeteer.launch({
  executablePath: mac ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : '/usr/bin/google-chrome', headless: true, protocolTimeout: 120000,
  args: [...(mac ? ['--use-angle=metal', '--enable-gpu'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--disable-dev-shm-usage']), '--ignore-gpu-blocklist', '--hide-scrollbars', '--no-first-run', '--mute-audio', '--force-color-profile=srgb', '--disable-features=LocalNetworkAccessChecks', ...extra],
})
