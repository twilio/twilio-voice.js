import * as assert from 'assert';
import Device from '../../lib/twilio/device';
import { generateAccessToken } from '../../tests/lib/token';

describe('Re-register after a signaling reconnect', function() {
  this.timeout(60000);
  Cypress.config('defaultCommandTimeout', 60000);

  let device: Device;
  let identity: string;
  let stream: any;
  let offlineCount: number;

  const waitForEvent = (emitter: any, name: string, ms: number) =>
    new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() =>
        reject(new Error(`No '${name}' within ${ms}ms, state ${device.state}`)), ms);
      emitter.once(name, () => {
        clearTimeout(timer);
        resolve();
      });
    });

  // A real close; WSTransport then reconnects on its own.
  const dropSocket = () => stream.transport._socket.close();

  beforeEach(async () => {
    identity = 'id1-' + Date.now();
    device = new Device(await generateAccessToken(identity));
    await device.register();
    stream = (device as any)._stream;
    offlineCount = 0;
    stream.on('offline', () => offlineCount++);
  });

  afterEach(() => {
    if (device) {
      device.destroy();
    }
  });

  it('should re-register when the first reconnect drops before the server answers', async () => {
    // PStream sends `listen` on open; closing in the same tick drops the
    // socket before the server's `connected` arrives.
    stream.transport.once('open', () => stream.transport._socket.close());

    const reconnected = waitForEvent(stream, 'connected', 30000);
    dropSocket();
    await reconnected;
    assert.strictEqual(offlineCount, 2);

    await waitForEvent(device, Device.EventName.Registered, 20000);
    assert.strictEqual(device.state, Device.State.Registered);
  });

  it('should stay unregistered after unregister() and a reconnect', async () => {
    await device.unregister();
    assert.strictEqual(device.state, Device.State.Unregistered);

    const reconnected = waitForEvent(stream, 'connected', 30000);
    dropSocket();
    await reconnected;

    // A re-register would have started in Device's own `connected` listener.
    assert.strictEqual(device.state, Device.State.Unregistered);
  });

  it('should stay unregistered after unregister() and updateToken()', async () => {
    await device.unregister();

    // The server answers the new token's `listen` with `connected`.
    const connected = waitForEvent(stream, 'connected', 10000);
    device.updateToken(await generateAccessToken(identity));
    await connected;

    assert.strictEqual(device.state, Device.State.Unregistered);
  });
});
