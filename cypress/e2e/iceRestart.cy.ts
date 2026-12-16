import * as assert from 'assert';
import Call from '../../lib/twilio/call';
import Device from '../../lib/twilio/device';
import { generateAccessToken } from '../../tests/lib/token';
import { expectEvent } from '../../tests/lib/util';

describe('ICE restart', function() {
  this.timeout(60000);
  Cypress.config('defaultCommandTimeout', 60000);

  let device1: Device;
  let device2: Device;
  let call1: Call;
  let call2: Call;

  beforeEach(async () => {
    const identity1 = 'id1-' + Date.now();
    const identity2 = 'id2-' + Date.now();
    const [token1, token2] = await Promise.all([
      generateAccessToken(identity1),
      generateAccessToken(identity2),
    ]);
    device1 = new Device(token1);
    device2 = new Device(token2);

    await device2.register();

    const incomingPromise: Promise<Call> = expectEvent(Device.EventName.Incoming, device2);
    call1 = await device1.connect({ params: { To: identity2 } });
    // Listen now: the caller can be accepted before the callee sees the call.
    const acceptPromise = expectEvent('accept', call1);
    call2 = await incomingPromise;
    call2.accept();
    await acceptPromise;

    // Restart a call whose media is up, as a reconnect does.
    const mediaHandler = (call1 as any)._mediaHandler;
    for (let i = 0; i < 100 && mediaHandler._iceState !== 'connected'; i++) {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.strictEqual(mediaHandler._iceState, 'connected');
  });

  afterEach(() => {
    [device1, device2].forEach(device => {
      if (device) {
        device.disconnectAll();
        device.destroy();
      }
    });
  });

  // A second restart right after the first, before its answer, used to loop:
  // Chrome and Safari reported gathering complete before the new candidates,
  // which read as a gathering failure, until the server rate limited the
  // reinvites and closed signaling.
  it('should send one reinvite for two back-to-back ICE restarts', async () => {
    const mediaHandler = (call1 as any)._mediaHandler;
    const reinvite = mediaHandler.pstream.reinvite;
    let reinvites = 0;
    mediaHandler.pstream.reinvite = function() {
      reinvites++;
      return reinvite.apply(this, arguments);
    };
    const gatheringFailures: string[] = [];
    const onicegatheringfailure = mediaHandler.onicegatheringfailure;
    mediaHandler.onicegatheringfailure = function(type: string) {
      gatheringFailures.push(type);
      return onicegatheringfailure.apply(this, arguments);
    };
    const errors: number[] = [];
    device1.on('error', (error: any) => errors.push(error.code));
    const startIceRestartTimeout = mediaHandler._startIceRestartTimeout;
    let restartTimeouts = 0;
    mediaHandler._startIceRestartTimeout = function() {
      restartTimeouts++;
      return startIceRestartTimeout.apply(this, arguments);
    };

    mediaHandler.iceRestart();
    mediaHandler.iceRestart();
    await new Promise(resolve => setTimeout(resolve, 3000));

    assert.strictEqual(reinvites, 1);
    assert.deepStrictEqual(gatheringFailures, []);
    assert.deepStrictEqual(errors, []);
    assert.strictEqual(call1.status(), Call.State.Open);
    // ICE stayed connected, so the answer ended the restart without a new timeout.
    assert.strictEqual(restartTimeouts, 1);
    assert.strictEqual(mediaHandler._isIceRestarting, false);
  });

  // A reconnect's backoff can fire after the call closed. The restart then armed
  // its timeout, which on Chrome later reported a media failure for the closed call.
  it('should not restart ICE after the call closes', async () => {
    const mediaHandler = (call1 as any)._mediaHandler;
    const failures: string[] = [];
    mediaHandler.onfailed = (message: string) => failures.push(message);
    call1.disconnect();
    mediaHandler.iceRestart();
    await new Promise(resolve => setTimeout(resolve, 16000));
    assert.deepStrictEqual(failures, []);
  });

  it('should send a new reinvite once a restart whose reinvite was lost times out', async () => {
    const mediaHandler = (call1 as any)._mediaHandler;
    const reinvite = mediaHandler.pstream.reinvite;
    let lost = 0;
    let sent = 0;
    mediaHandler.pstream.reinvite = function() {
      if (!lost) {
        lost++;
        return;
      }
      sent++;
      return reinvite.apply(this, arguments);
    };
    const events: string[] = [];
    ['reconnecting', 'disconnect', 'error'].forEach(name => call1.on(name, () => events.push(name)));

    mediaHandler.iceRestart();
    mediaHandler.iceRestart();
    await new Promise(resolve => setTimeout(resolve, 16000));
    assert.strictEqual(sent, 0);

    mediaHandler.iceRestart();
    await new Promise(resolve => setTimeout(resolve, 5000));

    assert.strictEqual(sent, 1);
    assert.strictEqual(mediaHandler.version.pc.signalingState, 'stable');
    assert.deepStrictEqual(events, []);
    assert.strictEqual(call1.status(), Call.State.Open);
  });
});
