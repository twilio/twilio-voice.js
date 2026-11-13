import * as assert from 'assert';
import { EventEmitter } from 'events';
import Device from '../../lib/twilio/device';
import { PreflightTest } from '../../lib/twilio/preflight/preflight';
import { Edge } from '../../lib/twilio/regions';
import { generateAccessToken } from '../../tests/lib/token';

const UNSUPPORTED_EDGES: any[] = [
  'ashburn.example.com',
  'a/b',
  'a:1',
  'a@b',
  'a?b',
  'a#b',
  ['ashburn', 'a.b'],
];

function isTwilioHost(url: string): boolean {
  return new URL(url).hostname.endsWith('.twilio.com');
}

describe('Edge validation', function() {
  let device: Device | undefined;
  let streams: FakePStream[];

  class FakePStream extends EventEmitter {
    constructor(public token: string, public uris: string[]) {
      super();
      streams.push(this);
    }
    setToken() { /* no-op */ }
    register() { /* no-op */ }
    destroy() { /* no-op */ }
    updatePreferredURI() { /* no-op */ }
    updateURIs() { /* no-op */ }
  }

  beforeEach(() => {
    streams = [];
  });

  afterEach(() => {
    if (device) {
      device.destroy();
      device = undefined;
    }
  });

  describe('with an unsupported edge', () => {
    UNSUPPORTED_EDGES.forEach((edge) => {
      it(`should reject ${JSON.stringify(edge)} in the constructor without connecting`, () => {
        assert.throws(
          () => new Device('token', { edge, PStream: FakePStream } as any),
          (error: any) => error.name === 'InvalidArgumentError',
        );
        assert.equal(streams.length, 0);
      });

      it(`should reject ${JSON.stringify(edge)} in updateOptions without changing the uris`, () => {
        device = new Device('token', { edge: Edge.Ashburn, PStream: FakePStream } as any);
        const uris = device['_chunderURIs'];
        assert.throws(
          () => device!.updateOptions({ edge }),
          (error: any) => error.name === 'InvalidArgumentError',
        );
        assert.deepEqual(device['_chunderURIs'], uris);
        assert.equal(streams.length, 0);
      });
    });

    it('should fail a PreflightTest with InvalidArgumentError', (done) => {
      const preflight = new PreflightTest('token', { edge: 'a@b' });
      preflight.on(PreflightTest.Events.Failed, (error: any) => {
        try {
          assert.equal(error.name, 'InvalidArgumentError');
          done();
        } catch (e) {
          done(e);
        }
      });
    });
  });

  describe('with a supported edge', () => {
    [Edge.SaoPauloIx, 'Ashburn', 'foo', ['DUBLIN', Edge.Frankfurt]].forEach((edge: any) => {
      it(`should build signaling uris under twilio.com for ${JSON.stringify(edge)}`, () => {
        device = new Device('token', { edge, PStream: FakePStream } as any);
        const expected = (Array.isArray(edge) ? edge : [edge])
          .map((e: string) => `wss://voice-js.${e}.twilio.com/signal`);
        assert.deepEqual(device['_chunderURIs'], expected);
      });
    });
  });

  describe('when the connected event has an unsupported edge and home', () => {
    it('should keep the signaling and insights hosts under twilio.com', () => {
      device = new Device('token', { edge: Edge.Dublin, PStream: FakePStream } as any);
      device['_setupStream']();
      assert.equal(streams.length, 1);

      streams[0].emit('connected', { edge: 'a@b', home: 'a@b', region: 'EU_IRELAND' });

      assert.equal(device.edge, Edge.Dublin);
      assert.equal(device['_preferredURI'], 'wss://voice-js.dublin.twilio.com/signal');
      assert.equal(device['_publisher']._host, 'eventgw.twilio.com');
      assert.ok(streams[0].uris.every(isTwilioHost));
    });
  });

  describe('against Twilio', () => {
    it('should register with a supported edge', () => {
      cy.wrap(null).then({ timeout: 30000 }, async () => {
        const token = await generateAccessToken('id-' + Date.now());
        device = new Device(token, { edge: Edge.Ashburn });
        await device.register();
        assert.equal(device.state, Device.State.Registered);
        assert.equal(device.edge, Edge.Ashburn);
        assert.ok(device['_chunderURIs'].every(isTwilioHost));
        assert.ok(isTwilioHost(`https://${device['_publisher']._host}`));
      });
    });
  });
});
