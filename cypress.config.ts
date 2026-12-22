// Loads the credentials README.md tells contributors to put in .env. Existing
// process.env values win, so CI is unaffected.
require('dotenv').config();

const { defineConfig } = require('cypress');
const VendorProxy = require('./tests/lib/vendorProxy');

module.exports = defineConfig({
  e2e: {
    defaultCommandTimeout: 10000,
    // Retry failing tests in CI only; fail fast when debugging locally.
    retries: { runMode: 3, openMode: 0 },
    supportFile: false,
    async setupNodeEvents(on, config) {
      on('before:browser:launch', (browser, launchOptions) => {
        if (browser.family === 'firefox') {
          launchOptions.preferences['media.navigator.streams.fake'] = true;
          return launchOptions;
        }
      });
      on('task', {
        log(message) {
          console.log(message);
          return null;
        },
      });

      // Specs read these with Cypress.expose(). CYPRESS_* variables only reach
      // config.env, so the gateway overrides are copied across.
      const vendorProxy = new VendorProxy();
      config.expose = {
        ...config.expose,
        DEVICE_CHUNDERW: config.env.DEVICE_CHUNDERW,
        DEVICE_EVENTGW: config.env.DEVICE_EVENTGW,
        VENDOR_PROXY_URL: await vendorProxy.start(),
        VENDOR_PROXY_SECRET: vendorProxy.secret,
      };
      on('after:run', () => vendorProxy.stop());

      return config;
    },
    specPattern: 'cypress/e2e/**/*.cy.ts',
  },
  reporter: 'cypress-multi-reporters',
  reporterOptions: {
    reporterEnabled: 'spec, mocha-junit-reporter',
    mochaJunitReporterReporterOptions: {
      mochaFile: 'reports/junit-report-[hash].xml',
    },
  },
});
