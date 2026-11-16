import * as assert from 'assert';
import { EventEmitter } from 'events';
import Device from '../../lib/twilio/device';
import { PreflightTest } from '../../lib/twilio/preflight/preflight';
import { Edge } from '../../lib/twilio/regions';

const UNSUPPORTED_EDGES: any[] = [
  'ashburn.example.com',
  'a/b',
  'a:1',
  'a@b',
  'a?b',
  'a#b',
  ['ashburn', 'a.b'],
  [],
  [, 'ashburn'],
];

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
      it(`should reject ${JSON.stringify(edge)} in the constructor`, () => {
        assert.throws(
          () => new Device('token', { edge, PStream: FakePStream } as any),
          (error: any) => error.name === 'InvalidArgumentError',
        );
      });

      it(`should reject ${JSON.stringify(edge)} in updateOptions without reconnecting`, () => {
        device = new Device('token', { edge: Edge.Ashburn, PStream: FakePStream } as any);
        device['_setupStream']();
        const uris = device['_chunderURIs'];
        assert.throws(
          () => device!.updateOptions({ edge }),
          (error: any) => error.name === 'InvalidArgumentError',
        );
        assert.deepEqual(device['_chunderURIs'], uris);
        assert.equal(streams.length, 1);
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

  describe('when the constructor rejects the edge', () => {
    it('should not leave page listeners attached', () => {
      const original = window.addEventListener;
      const names: string[] = [];
      window.addEventListener = function(this: any, name: string, ...rest: any[]) {
        names.push(name);
        return (original as any).call(this, name, ...rest);
      } as any;
      try {
        assert.throws(() => new Device('token', { edge: 'a@b', PStream: FakePStream } as any));
        assert.deepEqual(names.filter((n) => n === 'pagehide' || n === 'pageshow'), []);
      } finally {
        window.addEventListener = original;
      }
    });
  });

  describe('when the connected event has an unsupported edge and home', () => {
    let warnings: string[];

    beforeEach(() => {
      warnings = [];
      device = new Device('token', { edge: Edge.Dublin, PStream: FakePStream } as any);
      device['_log'].warn = (message: string) => { warnings.push(message); };
      device['_setupStream']();
      assert.equal(streams.length, 1);
    });

    it('should keep the signaling and insights hosts under twilio.com', () => {
      streams[0].emit('connected', { edge: 'a@b', home: 'a@b', region: 'EU_IRELAND' });

      assert.equal(device!.edge, Edge.Dublin);
      assert.equal(device!['_preferredURI'], 'wss://voice-js.dublin.twilio.com/signal');
      assert.equal(device!['_publisher']._host, 'eventgw.twilio.com');
      assert.deepEqual(warnings, [
        'Ignoring unsupported edge from the stream#connected event.',
        'Ignoring unsupported home from the stream#connected event.',
      ]);
    });

    it('should clear the preferred uri when the region has no edge', () => {
      streams[0].emit('connected', { edge: Edge.Dublin, home: 'ie1', region: 'EU_IRELAND' });
      streams[0].emit('connected', { edge: 'a@b', home: 'ie1', region: 'US_EAST_OHIO' });

      assert.equal(device!['_preferredURI'], null);
      assert.deepEqual(warnings, [
        'Ignoring unsupported edge from the stream#connected event.',
        'Could not parse a preferred URI from the stream#connected event.',
      ]);
    });
  });

  describe('when the eventgw option is set and the connected event has an unsupported home', () => {
    it('should keep the eventgw option as the insights host', () => {
      const eventgw = 'eventgw.stage.twilio.com';
      device = new Device('token', { edge: Edge.Dublin, eventgw, PStream: FakePStream } as any);
      device['_log'].warn = () => { /* no-op */ };
      device['_setupStream']();

      streams[0].emit('connected', { edge: Edge.Dublin, home: 'a@b', region: 'EU_IRELAND' });
      assert.equal(device!['_publisher']._host, eventgw);

      device!.updateOptions({ appName: 'foo' });
      assert.equal(device!['_publisher']._host, eventgw);
    });
  });
});
