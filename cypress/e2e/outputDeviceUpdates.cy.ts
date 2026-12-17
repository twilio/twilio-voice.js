import * as assert from 'assert';
import Call from '../../lib/twilio/call';
import Device from '../../lib/twilio/device';
import { generateAccessToken } from '../../tests/lib/token';
import { expectEvent } from '../../tests/lib/util';

// Speaker changes during a call that land while an earlier change is still being
// applied, or before the call has any remote audio to play.
describe('Overlapping output device updates', function() {
  this.timeout(30000);
  Cypress.config('defaultCommandTimeout', 30000);

  // Outputs that exist only in enumeration, with a slow setSinkId so the updates overlap,
  // and one whose setSinkId fails at once.
  const FAKE_OUTPUT_IDS = ['fake-output-a', 'fake-output-b'];
  const BROKEN_OUTPUT_ID = 'fake-output-broken';
  // Every call starts here. With no 'default' output, as in Firefox, the SDK would
  // otherwise pick the first listed output, which can be a fake one.
  const START_OUTPUT_ID = 'fake-output-start';
  const ALL_FAKE_IDS = FAKE_OUTPUT_IDS.concat(BROKEN_OUTPUT_ID, START_OUTPUT_ID);
  const fakeOutputs = ALL_FAKE_IDS.map(deviceId => ({
    deviceId,
    groupId: deviceId,
    kind: 'audiooutput',
    label: deviceId,
    toJSON() { return this; },
  })) as MediaDeviceInfo[];

  const originalSetSinkId = HTMLMediaElement.prototype.setSinkId;
  const originalSetRemoteDescription = RTCPeerConnection.prototype.setRemoteDescription;
  let devices: Device[];
  let releaseAnswer: () => void;
  // The caller's audio elements, and the sink each element last switched to.
  let callElements: Set<HTMLMediaElement>;
  let sinks: WeakMap<HTMLMediaElement, string>;
  let unhandled: any[];
  const onUnhandledRejection = (event: PromiseRejectionEvent) => {
    unhandled.push(event.reason);
  };

  const poll = async (what: string, condition: () => boolean, timeoutMS: number) => {
    const deadline = Date.now() + timeoutMS;
    while (!condition()) {
      if (Date.now() > deadline) {
        throw new Error(`Timed out waiting for ${what}`);
      }
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  };

  const within = <T>(what: string, promise: Promise<T>, timeoutMS: number): Promise<T> => {
    let timer: ReturnType<typeof setTimeout>;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Timed out waiting for ${what}`)), timeoutMS);
    });
    // A late rejection must not land on a later test as unhandled.
    promise.catch(() => undefined);
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
  };

  const createDevice = async (identity: string, options?: Device.Options): Promise<Device> => {
    const device = new Device(await generateAccessToken(identity), options);
    devices.push(device);
    return device;
  };

  beforeEach(() => {
    devices = [];
    unhandled = [];
    releaseAnswer = () => undefined;
    callElements = new Set();
    sinks = new WeakMap();
    window.addEventListener('unhandledrejection', onUnhandledRejection);
    HTMLMediaElement.prototype.setSinkId = function(sinkId: string) {
      if (sinkId === BROKEN_OUTPUT_ID) {
        return Promise.reject(new DOMException('Requested device not found', 'NotFoundError'));
      }
      let set: Promise<unknown>;
      if (FAKE_OUTPUT_IDS.includes(sinkId)) {
        set = new Promise(resolve => setTimeout(resolve, 500));
      } else if (sinkId === START_OUTPUT_ID) {
        set = Promise.resolve();
      } else {
        set = originalSetSinkId.call(this, sinkId);
      }
      return set.then(() => {
        sinks.set(this, sinkId);
      });
    };
  });

  afterEach(() => {
    releaseAnswer();
    HTMLMediaElement.prototype.setSinkId = originalSetSinkId;
    RTCPeerConnection.prototype.setRemoteDescription = originalSetRemoteDescription;
    window.removeEventListener('unhandledrejection', onUnhandledRejection);
    devices.forEach(device => {
      device.disconnectAll();
      device.destroy();
    });
  });

  // Places a call from a Device that lists the fake outputs. The caller's leg is answered
  // by the TwiML app, so call1 can accept before the callee sees the call.
  const placeCall = async () => {
    const identity1 = 'id1-' + Date.now();
    const identity2 = 'id2-' + Date.now();
    const [device1, device2] = await Promise.all([
      createDevice(identity1, {
        enumerateDevices: () => navigator.mediaDevices.enumerateDevices()
          .then(list => list.concat(fakeOutputs)),
      } as any),
      createDevice(identity2),
    ]);
    // Otherwise its sounds can reach a fake output after afterEach restores setSinkId.
    device1.audio!.disconnect(false);
    device1.audio!.outgoing(false);
    await Promise.all([device1.register(), device2.register()]);
    await poll('the fake outputs', () => ALL_FAKE_IDS.every(id => device1.audio!.availableOutputDevices.has(id)), 10000);
    await device1.audio!.speakerDevices.set(START_OUTPUT_ID);

    const incoming: Promise<Call> = expectEvent(Device.EventName.Incoming, device2);
    const call1 = await device1.connect({ params: { To: identity2 } });
    const accepted = expectEvent('accept', call1);
    const mediaHandler = (call1 as any)._mediaHandler;
    const createAudio = mediaHandler._createAudio;
    mediaHandler._createAudio = function() {
      const element = createAudio.apply(this, arguments);
      callElements.add(element);
      return element;
    };
    const answer = async (speakerId = START_OUTPUT_ID) => {
      const call2 = await within('the incoming call', incoming, 10000);
      call2.accept();
      await within('the accept', accepted, 10000);
      await poll('the call audio', () => !!mediaHandler._masterAudio && mediaHandler._masterAudioDeviceId === speakerId, 10000);
    };
    return { answer, device1, mediaHandler };
  };

  // Checks the SDK's bookkeeping and what the browser is actually playing: exactly one
  // unpaused element plays the call's audio, on the expected sink.
  const assertPlayingOn = (mediaHandler: any, deviceId: string) => {
    assert.strictEqual(mediaHandler._masterAudioDeviceId, deviceId);
    assert.deepStrictEqual(Array.from(mediaHandler.outputs.keys()), [deviceId]);
    const audible = Array.from(callElements)
      .filter(element => !element.paused && element.srcObject instanceof MediaStream)
      .map(element => sinks.get(element) ?? (element as any).sinkId);
    assert.deepStrictEqual(audible, [deviceId]);
  };

  // Give a stray rejection time to surface as unhandled.
  const assertNoUnhandledRejection = async () => {
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.deepStrictEqual(unhandled, []);
  };

  it('should play the call through the last speaker device set', async () => {
    const { answer, device1, mediaHandler } = await placeCall();
    await answer();

    // The second set lands while the first is still moving the call audio.
    const first = device1.audio!.speakerDevices.set(FAKE_OUTPUT_IDS[0]);
    await new Promise(resolve => setTimeout(resolve, 100));
    assert(!mediaHandler.outputs.has(FAKE_OUTPUT_IDS[0]), 'Expected the first set to still be running');
    const second = device1.audio!.speakerDevices.set(FAKE_OUTPUT_IDS[1]);
    const results = await within('the speaker updates', Promise.allSettled([first, second]), 10000);

    const rejected = results.filter(result => result.status === 'rejected');
    assert.deepStrictEqual(rejected, []);
    assertPlayingOn(mediaHandler, FAKE_OUTPUT_IDS[1]);
    await assertNoUnhandledRejection();
  });

  it('should apply a speaker device set before the call has remote audio', async () => {
    // The remote audio arrives with the answer, so hold the answer until the speaker is set.
    const answerHeld = new Promise<void>(resolve => { releaseAnswer = resolve; });
    RTCPeerConnection.prototype.setRemoteDescription = function(...args: any[]) {
      return answerHeld.then(() => originalSetRemoteDescription.apply(this, args as any));
    } as any;

    const { answer, device1, mediaHandler } = await placeCall();
    await poll('the peer connection', () => !!mediaHandler.version, 10000);
    assert(!mediaHandler.pcStream, 'Expected a call with no remote audio yet');

    await within('the speaker update before the remote audio',
      device1.audio!.speakerDevices.set(FAKE_OUTPUT_IDS[0]), 10000);
    releaseAnswer();
    await answer(FAKE_OUTPUT_IDS[0]);
    assertPlayingOn(mediaHandler, FAKE_OUTPUT_IDS[0]);

    await within('the speaker update after the answer',
      device1.audio!.speakerDevices.set(FAKE_OUTPUT_IDS[1]), 10000);
    assertPlayingOn(mediaHandler, FAKE_OUTPUT_IDS[1]);
    await assertNoUnhandledRejection();
  });

  it('should keep applying speaker device sets after one fails to attach the call audio', async () => {
    const { answer, device1, mediaHandler } = await placeCall();
    await answer();

    const processor = {
      createProcessedStream: () => Promise.reject(new Error('processing failed')),
      destroyProcessedStream: () => Promise.resolve(),
    };
    await device1.audio!.addProcessor(processor, true);
    const failed = await within('the speaker update that cannot attach',
      device1.audio!.speakerDevices.set(FAKE_OUTPUT_IDS[0]).then(() => 'resolved', () => 'rejected'), 10000);
    assert.strictEqual(failed, 'rejected');

    await device1.audio!.removeProcessor(processor, true);
    await within('the next speaker update',
      device1.audio!.speakerDevices.set(FAKE_OUTPUT_IDS[1]), 10000);
    assertPlayingOn(mediaHandler, FAKE_OUTPUT_IDS[1]);
    await assertNoUnhandledRejection();
  });

  it('should finish a failed speaker device set before applying the next', async () => {
    const { answer, device1, mediaHandler } = await placeCall();
    await answer();
    const created: string[] = [];
    const createAudioOutput = mediaHandler._createAudioOutput;
    mediaHandler._createAudioOutput = function(id: string) {
      created.push(id);
      return createAudioOutput.call(this, id);
    };

    // The broken output fails at once while the other output of the same set is still being created.
    const first = device1.audio!.speakerDevices.set([BROKEN_OUTPUT_ID, FAKE_OUTPUT_IDS[1]]);
    await new Promise(resolve => setTimeout(resolve, 100));
    assert(!mediaHandler.outputs.has(FAKE_OUTPUT_IDS[1]), 'Expected the first set to still be running');
    const second = device1.audio!.speakerDevices.set(FAKE_OUTPUT_IDS[1]);
    const results = await within('the speaker updates', Promise.allSettled([first, second]), 10000);

    assert.deepStrictEqual(results.map(result => result.status), ['rejected', 'fulfilled']);
    assertPlayingOn(mediaHandler, FAKE_OUTPUT_IDS[1]);
    assert.deepStrictEqual(created, [BROKEN_OUTPUT_ID, FAKE_OUTPUT_IDS[1]]);
    await assertNoUnhandledRejection();
  });

  it('should move the call audio to a speaker that is still selected when one set drops two', async () => {
    const { answer, device1, mediaHandler } = await placeCall();
    await answer();
    // Two steps, so the output after the main one is the one dropped next.
    await within('the second speaker', device1.audio!.speakerDevices.set([START_OUTPUT_ID, FAKE_OUTPUT_IDS[0]]), 10000);
    await within('the third speaker', device1.audio!.speakerDevices.set([START_OUTPUT_ID].concat(FAKE_OUTPUT_IDS)), 10000);
    assert.deepStrictEqual(Array.from(mediaHandler.outputs.keys()), [START_OUTPUT_ID].concat(FAKE_OUTPUT_IDS));

    await within('the speaker update', device1.audio!.speakerDevices.set(FAKE_OUTPUT_IDS[1]), 10000);
    assertPlayingOn(mediaHandler, FAKE_OUTPUT_IDS[1]);
    await assertNoUnhandledRejection();
  });
});
