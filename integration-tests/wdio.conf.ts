import url from 'node:url'
import path from 'node:path'
import fs from 'node:fs'

// See also https://webdriver.io/docs/extension-testing/web-extensions/#firefox
function getExtensionFilePath(): string {
  const extensionsDir = url.fileURLToPath(
    new URL('../web-ext-artifacts', import.meta.url),
  )
  const extensionsFiles = fs.globSync('known_sites-*.zip', {
    cwd: extensionsDir,
  })
  if (extensionsFiles.length !== 1) {
    throw Error(
      `expected one extension file, found: ${extensionsFiles.toString()}`,
    )
  }
  return path.join(extensionsDir, extensionsFiles[0])
}

// TODO(wdio): Use proper WebdriverIO API for this once available, see
// https://github.com/Marcono1234/known-sites-extension/issues/129
async function enableExtensionForPrivateMode() {
  await browser.url('about:addons')
  // Open extensions tab
  await $(
    'moz-page-nav-button[id="category-extension"][view="extension"]',
  ).click()
  // Expand extension settings
  const addonId = 'known-sites@marcono1234.invalid'
  await $(`addon-card[addon-id="${addonId}"]`).click()
  // Allow running in private mode
  await $(
    `addon-card[addon-id="${addonId}"] span[data-l10n-id="addon-detail-private-browsing-allow"]`,
  ).click()

  // Set up new tab to not affect extension navigation
  await setUpNewTab()
}

async function installExtension(capabilities: WebdriverIO.Capabilities) {
  const browserName = capabilities.browserName
  if (browserName === 'firefox') {
    const extensionFilePath = getExtensionFilePath()
    await browser.installExtension(extensionFilePath)
  } else {
    // Could probably support other browsers as well (see also WebdriverIO docs), but
    // currently this extension is mainly developed for Firefox
    throw new Error(`cannot install extension for browser '${browserName}'`)
  }

  await enableExtensionForPrivateMode()
}

/**
 * Sets up a new browser tab.
 *
 * The extension shows a "Go back" / "Close tab" button depending on whether the current tab
 * has previous history entries; therefore use a new tab for every test.
 * Ideally would use `browser.reloadSession()` to avoid tests affecting each other (e.g.
 * regarding whether a website is 'known'), however as mentioned by the documentation
 * `reloadSession` this has quite some overhead, and would also require reinstalling the
 * extension every time.
 */
async function setUpNewTab() {
  const oldWindow = await browser.getWindowHandle()
  const tabHandle = (await browser.createWindow('tab')).handle
  await browser.switchToWindow(oldWindow)
  await browser.closeWindow()
  // Make sure new tab gets focus, in case `closeWindow()` somehow focused another window
  await browser.switchToWindow(tabHandle)
}

const LOCALE_EN_US = 'en-US'

// Separate file, to only use that for determining CI cache key
import browserConfig from './browser-config.json' with { type: 'json' }
/**
 * Cache directory for storing driver and browser binaries.
 *
 * This is a directory relative to the project instead of the default OS temp dir to:
 * - make it more obvious where the binaries are stored (and how large they are)
 * - cache them in CI
 */
const CACHE_DIR = 'cache-dir'

function createFirefoxCapabilities(
  firefoxArgs: string[] | undefined = undefined,
  wdioSpecs: string[] | undefined = undefined,
): WebdriverIO.Capabilities {
  return {
    browserName: 'firefox',
    browserVersion: browserConfig.firefoxVersion,
    'moz:firefoxOptions': {
      prefs: {
        // Explicitly specify locale to not be affected by browser default locale / OS locale
        // (assumes that en-US is already available for this Firefox installation)
        'intl.locale.requested': LOCALE_EN_US,
        // Prevent Windows notifications for pinning to taskbar, and overwriting start menu entries
        // See https://github.com/puppeteer/puppeteer/issues/15983
        // TODO(wdio): Remove once these are included in Puppeteer (transitively through WebdriverIO)
        'browser.bypassAutoTriggerActions': true,
        'browser.privateWindowSeparation.enabled': false,
      },
      args: firefoxArgs,
    },
    'wdio:geckodriverOptions': {
      cacheDir: CACHE_DIR,
      geckoDriverVersion: browserConfig.geckodriverVersion,
      /*
       * It seems for recent Firefox versions system access is required for the tests; otherwise
       * - cannot perform any assertions on the extension blocked page
       * - cannot use test-helper's `runAsExtension`
       * - cannot test behavior when opening `about:...` tabs
       *
       * See https://source.firefox.dev/docs/testing/geckodriver/Flags.html#allow-system-access
       */
      // @ts-expect-error: WebdriverIO type declarations don't include this, but it is properly passed to Geckodriver
      allowSystemAccess: true,
    },
    'wdio:specs': wdioSpecs,
  }
}

export const config: WebdriverIO.Config = {
  runner: 'local',
  tsConfigPath: './tsconfig.json',

  // Test files, each run in a separate worker process
  specs: ['./specs/**/*.ts'],

  maxInstances: 4,
  capabilities: [
    createFirefoxCapabilities(),
    // Separate configuration which runs a subset of the tests in a Firefox Private mode window
    createFirefoxCapabilities(
      [
        // Run in Private mode, see https://wiki.mozilla.org/Firefox/CommandLineOptions#-private-window
        '-private-window',
      ],
      [
        // Only run a subset of all tests in Private mode
        'basic.ts',
      ],
    ),
  ],

  logLevel: 'warn',

  // Test framework
  framework: 'mocha',

  // Test results reporter for console
  reporters: ['spec'],

  // Options to be passed to Mocha
  // See the full list at http://mochajs.org/
  mochaOpts: {
    ui: 'bdd',
    // Use rather high timeout; it seems initial start time of browser is included in this, so low timeout
    // value can cause test failures
    timeout: 60_000, // milliseconds
  },

  // Retry tests; sometimes they fail with "WebDriverError: TypeError: can't access dead object when running ..."
  // Not sure why; is the test setup flawed? (TODO?)
  // Retry the whole spec (instead of individual tests) since the spec is stateful and might have modified browser
  // state already (e.g. cache of 'known sites' tracked by the extension)
  specFileRetries: 2,

  // Set up mocking in `beforeSuite()` instead of `before()`, otherwise it seems this might run before installation
  // of the extension, and then installation fails with cryptic error
  beforeSuite: async () => {
    // Content of opened websites does not actually matter for the integration tests (and for `.invalid` URLs must
    // cancel request, otherwise browser shows a network error page, and URL assertions in tests fail), therefore
    // provide mock responses
    const mock = await browser.mock('**')
    mock.respond(
      `<!doctype html>
        <html lang="en">
          <head>
            <title>Dummy Page</title>
          </head>
          <body>
            <h1>Dummy Page</h1>
          </body>
        </html>`,
      {
        fetchResponse: false,
        statusCode: 200,
        headers: { 'Content-Type': 'text/html' },
      },
      false, // apply for all requests
    )
  },

  // Note: If this fails, it might not actually cause test execution to fail, see https://github.com/webdriverio/webdriverio/issues/12138
  /** Executed before test execution */
  before: async (capabilities) => {
    // Check actual browser locale; it seems if browser does not support specified locale it silently falls back to default locale?
    // TODO: Might be more correct to use `browser.i18n.getUILanguage()` (which specifies the browser language)
    //   than `navigator.language` (which is the preferred website language)? But would have to run this in extension
    //   context then to access `browser.i18n` API
    const locale = await browser.execute(() => navigator.language)
    if (locale !== LOCALE_EN_US) {
      throw new Error(
        `locale ${LOCALE_EN_US} was not used; actual locale is: ${locale}`,
      )
    }
    await installExtension(capabilities as WebdriverIO.Capabilities)
  },

  beforeTest: async (_test, context) => {
    // TODO: Is this the intended use case for `context`?
    /* eslint-disable-next-line @typescript-eslint/no-unsafe-member-access */
    context['known-window-handles'] = await browser.getWindowHandles()
  },
  afterTest: async (test, context) => {
    // To be safe close all windows which did not exist when the test started; even though the
    // tests should do this themselves, if they fail then other tests might fail with confusing
    // errors if there are still additional windows open
    /* eslint-disable-next-line @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment */
    const knownWindowHandles = context['known-window-handles']
    if (!Array.isArray(knownWindowHandles) || knownWindowHandles.length === 0) {
      // There should always be at least one window handle; otherwise something with this test / cleanup setup is broken
      throw new Error(`No known window handles: ${knownWindowHandles}`)
    }

    const handlesToClose = (await browser.getWindowHandles()).filter(
      (h) => !knownWindowHandles.includes(h),
    )
    if (handlesToClose.length > 0) {
      console.warn(
        `Test '${test.parent}: ${test.title}' has ${handlesToClose.length} unclosed window handles; closing them`,
      )

      for (const handle of handlesToClose) {
        await browser.switchToWindow(handle)
        await browser.closeWindow()
      }
    }

    await setUpNewTab()
  },
}
