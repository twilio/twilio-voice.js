// A stalled reconnect fails as a bare "Timed out" with nothing to show whether
// the SDK ever reached its give-up check, so keep a rolling buffer of the
// browser console and print it when a test fails. The buffer is not cleared
// between tests because a stall often begins in an earlier one.

const BUFFER_LIMIT = 500;
const LEVELS = ['debug', 'log', 'info', 'warn', 'error'] as const;

const buffer: string[] = [];

const format = (arg: any): string => {
  if (typeof arg === 'string') {
    return arg;
  }
  try {
    return JSON.stringify(arg);
  } catch {
    return String(arg);
  }
};

// The spec never calls cy.visit, so the SDK runs in this window, not in an app
// window that window:before:load would hand us. Patch it before the spec loads.
LEVELS.forEach((level) => {
  const original = console[level].bind(console);
  console[level] = (...args: any[]) => {
    original(...args);
    // CI logs are public, and the signaling debug log carries the access token.
    const line = args.map(format).join(' ').replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '<redacted jwt>');
    buffer.push(`${new Date().toISOString()} [${level}] ${line}`);
    if (buffer.length > BUFFER_LIMIT) {
      buffer.shift();
    }
  };
});

afterEach(function(this: Mocha.Context) {
  if (this.currentTest && this.currentTest.state === 'failed' && buffer.length) {
    cy.task('log', [
      `----- browser console (last ${buffer.length}) -----`,
      ...buffer,
      '----- end browser console -----',
    ].join('\n'), { log: false });
  }
});
