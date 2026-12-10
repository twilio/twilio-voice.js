import * as assert from 'assert';
import Call from '../../lib/twilio/call';
import Device from '../../lib/twilio/device';
import { generateAccessToken } from '../../tests/lib/token';
import { expectEvent, grantMicPermission, isFirefox, waitFor } from '../../tests/lib/util';

// The SDK reacquires the input device on its own after a device change. Each test makes that
// recovery fail and expects the SDK to catch it rather than leave an unhandled rejection.
describe('Input device recovery failures', function() {
  this.timeout(30000);
  Cypress.config('defaultCommandTimeout', 30000);

  let devices: Device[];
  // Inputs left out of enumeration, as if unplugged, and inputs added to it.
  let hiddenDeviceIds: Set<string>;
  let addedDevices: MediaDeviceInfo[];
  // When set, every getUserMedia or enumerateDevices request fails with this error.
  let mediaFailure: Error | null;
  let enumerateFailure: Error | null;
  // Resolves on the first failed request.
  let failed: Promise<void>;
  let notifyFailed: () => void;
  let unhandled: any[];
  const onUnhandledRejection = (event: PromiseRejectionEvent) => {
    unhandled.push(event.reason);
  };

  const fail = (error: Error): Promise<never> => {
    notifyFailed();
    return Promise.reject(error);
  };

  // Waits for the first failed request, then gives a rejection time to surface as unhandled.
  const expectCaughtFailure = async () => {
    await waitFor(failed, 10000);
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.deepStrictEqual(unhandled, []);
  };

  const createDevice = async (identity: string): Promise<Device> => {
    const device = new Device(await generateAccessToken(identity), {
      enumerateDevices: () => enumerateFailure
        ? fail(enumerateFailure)
        : navigator.mediaDevices.enumerateDevices()
          .then(list => list.filter(info => !hiddenDeviceIds.has(info.deviceId)).concat(addedDevices)),
      getUserMedia: (constraints: MediaStreamConstraints) => mediaFailure
        ? fail(mediaFailure)
        : navigator.mediaDevices.getUserMedia(constraints),
    } as any);
    devices.push(device);
    return device;
  };

  const otherInputId = (device: Device): string => {
    const id = Array.from(device.audio!.availableInputDevices.keys())
      .find(deviceId => !['default', 'communications', 'fallback'].includes(deviceId));
    assert(id, 'Expected a real non-default input device');
    return id!;
  };

  const dispatchDeviceChange = () => navigator.mediaDevices.dispatchEvent(new Event('devicechange'));

  beforeEach(() => {
    devices = [];
    hiddenDeviceIds = new Set();
    addedDevices = [];
    mediaFailure = null;
    enumerateFailure = null;
    failed = new Promise(resolve => { notifyFailed = resolve; });
    unhandled = [];
    window.addEventListener('unhandledrejection', onUnhandledRejection);
  });

  afterEach(() => {
    window.removeEventListener('unhandledrejection', onUnhandledRejection);
    devices.forEach(device => {
      device.disconnectAll();
      device.destroy();
    });
  });

  it('should catch a failed recovery after the selected input is lost', async () => {
    // Firefox's fake media lists one input, so add another for the SDK to fall back to.
    addedDevices.push({ deviceId: 'fallback', groupId: '', kind: 'audioinput', label: 'Fallback' } as MediaDeviceInfo);
    const device = await createDevice('recovery-' + Date.now());
    await grantMicPermission(device);
    const selectedId = otherInputId(device);
    await device.audio!.setInputDevice(selectedId);

    hiddenDeviceIds.add(selectedId);
    mediaFailure = new DOMException('Could not start audio source', 'NotReadableError');
    dispatchDeviceChange();
    await expectCaughtFailure();
    assert.strictEqual(device.audio!.inputDevice, null);
  });

  it('should catch a failed refresh of the default input after a device change', async function() {
    if (isFirefox()) {
      // Firefox lists no 'default' input, so this path never runs there.
      this.skip();
    }
    const device = await createDevice('recovery-' + Date.now());
    await grantMicPermission(device);
    await device.audio!.setInputDevice('default');

    hiddenDeviceIds.add(otherInputId(device));
    mediaFailure = new DOMException('Could not start audio source', 'NotReadableError');
    dispatchDeviceChange();
    await expectCaughtFailure();
  });

  it('should catch a failed device enumeration after a device change', async () => {
    const device = await createDevice('recovery-' + Date.now());
    await grantMicPermission(device);

    enumerateFailure = new Error('enumerateDevices failed');
    dispatchDeviceChange();
    await expectCaughtFailure();
  });

  it('should catch a failed first device enumeration', async () => {
    enumerateFailure = new Error('enumerateDevices failed');
    await createDevice('recovery-' + Date.now());
    await expectCaughtFailure();
  });

  it('should catch a failed reopen of the lost default input during a call', async () => {
    const calleeIdentity = 'callee-' + Date.now();
    const caller = await createDevice('caller-' + Date.now());
    const callee = await createDevice(calleeIdentity);
    await callee.register();
    const incoming: Promise<Call> = expectEvent(Device.EventName.Incoming, callee);
    await caller.connect({ params: { To: calleeIdentity } });
    const call = await incoming;
    const accept = expectEvent('accept', call);
    call.accept();
    await waitFor(accept, 15000);

    mediaFailure = new DOMException('Could not start audio source', 'NotReadableError');
    call.getLocalStream()!.getAudioTracks()[0].stop();
    callee.audio!.emit('deviceChange', []);
    await expectCaughtFailure();
    assert.strictEqual(call.status(), Call.State.Open);
  });
});
