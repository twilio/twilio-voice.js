import * as assert from 'assert';
import * as sinon from 'sinon';
import {
  createEventGatewayURI,
  createSignalingEndpointURL,
  defaultEdge,
  Edge,
  getChunderURIs,
  getRegionShortcode,
  isValidEdge,
  Region,
  regionShortcodes,
} from '../../lib/twilio/regions';

describe('regions', () => {
  describe('createEventGatewayURI', () => {
    [null, '', undefined, 0].forEach((home: any) => {
      it(`should set event gateway uri to eventgw.twilio.com if home is '${home}'`, () => {
        assert.equal(createEventGatewayURI(home), 'eventgw.twilio.com');
      });
    });

    Object.values(Region).concat(['foo', 'bar'] as any).forEach((home: any) => {
      it(`should set event gateway uri to eventgw.${home}.twilio.com when home is set to '${home}'`, () => {
        assert.equal(createEventGatewayURI(home), `eventgw.${home}.twilio.com`);
      });
    });

    ['us1.example.com', 'a/b', 'a@b', 'a:1', 'a?b', 'a#b', 'us1 ', {}, ['us1']].forEach((home: any) => {
      it(`should set event gateway uri to eventgw.twilio.com if home is not a hostname label: ${JSON.stringify(home)}`, () => {
        assert.equal(createEventGatewayURI(home), 'eventgw.twilio.com');
      });
    });
  });

  describe('getChunderURIs', () => {
    describe('with invalid parameter typings', async () => {
      [
        {},
        2,
      ].forEach((edge) => {
        describe(`edge "${edge}"`, () => {
          it('should throw', () => {
            assert.throws(() => {
              getChunderURIs(edge as any);
            });
          });
        });
      });
    });

    describe('without edge', () => {
      it('should return the default chunder uri', () => {
        const uris = getChunderURIs(undefined);
        assert.deepEqual(uris, ['voice-js.roaming.twilio.com']);
      });
    });

    describe('with edge', () => {
      describe('for known edges', () => {
        Object.values(Edge).forEach((edge) => {
          describe(edge, () => {
            it('should return the right chunder uri', () => {
              const uris = getChunderURIs(edge);
              assert.deepEqual(uris, [`voice-js.${edge}.twilio.com`]);
            });
          });
        });
      });

      describe('for unknown edges', () => {
        it('should transform the uri properly', () => {
          const uris = getChunderURIs('foo');
          assert.deepEqual(uris, ['voice-js.foo.twilio.com']);
        });
      });

      describe('for mixed-case edges', () => {
        it('should keep the value as passed', () => {
          assert.deepEqual(getChunderURIs('Ashburn'), ['voice-js.Ashburn.twilio.com']);
          assert.deepEqual(getChunderURIs(['SAO-PAULO-IX']), ['voice-js.SAO-PAULO-IX.twilio.com']);
        });
      });

      describe('for edges that are not a hostname label', () => {
        [
          'ashburn.example.com',
          'a.b',
          'a/b',
          'a:1',
          'a@b',
          'a?b',
          'a#b',
          'a%40b',
          'a_b',
          'ashburn ',
          ['ashburn', 'a.b'],
          ['ashburn', ''],
          ['ashburn', 2],
          ['ashburn', null],
        ].forEach((edge: any) => {
          it(`should throw InvalidArgumentError for ${JSON.stringify(edge)}`, () => {
            assert.throws(() => getChunderURIs(edge), (error: any) => {
              return error.name === 'InvalidArgumentError'
                && /only letters, digits and hyphens/.test(error.message);
            });
          });
        });

        it('should not echo the value in the error message', () => {
          assert.throws(() => getChunderURIs('a@b'), (error: any) => !error.message.includes('a@b'));
        });
      });

      describe('for an empty array', () => {
        it('should return no uris', () => {
          assert.deepEqual(getChunderURIs([]), []);
        });
      });

      describe('for default (roaming) edge', () => {
        it('should transform the uri properly', () => {
          const uris = getChunderURIs('roaming');
          assert.deepEqual(uris, ['voice-js.roaming.twilio.com']);
        });
      });

      describe('for multiple edges', () => {
        it('should return the right chunder uris', () => {
          const uris = getChunderURIs(['singapore', 'sydney']);
          assert.deepEqual(uris, [
            'voice-js.singapore.twilio.com',
            'voice-js.sydney.twilio.com',
          ]);
        });

        it('should not throw if roaming is provided in the edge array', () => {
          assert(getChunderURIs(['roaming']));
        });

        it('should not throw if roaming is provided as a string', () => {
          assert(getChunderURIs('roaming'));
        });
      });
    });
  });

  describe('isValidEdge', () => {
    it('should accept every Edge value, in any case', () => {
      Object.values(Edge).forEach((edge) => {
        assert.equal(isValidEdge(edge), true);
        assert.equal(isValidEdge(edge.toUpperCase()), true);
      });
    });

    it('should accept an unlisted hostname label', () => {
      assert.equal(isValidEdge('foo'), true);
      assert.equal(isValidEdge('us1'), true);
    });

    it('should accept an array of hostname labels', () => {
      assert.equal(isValidEdge([Edge.Dublin, Edge.Frankfurt]), true);
    });

    [undefined, null, '', 'a.b', 'a@b', 'a/b', 'US_EAST_OHIO', 2, {}, [Edge.Dublin, 'a@b']].forEach((value: any) => {
      it(`should reject ${JSON.stringify(value)}`, () => {
        assert.equal(isValidEdge(value), false);
      });
    });
  });

  describe('getRegionShortcode', () => {
    it('should return the correct region from the shortcode', () => {
      Object.entries(regionShortcodes).forEach(([shortcode, region]) => {
        const result = getRegionShortcode(shortcode);
        assert.equal(result, region);
      });
    });

    it('should return null for an unknown shortcode', () => {
      const result = getRegionShortcode('foo');
      assert.equal(result, null);
    });
  });

  describe('createSignalingEndpointURL', () => {
    it('should transform a uri into an endpoint', () => {
      const uri = 'foobar';
      const url = createSignalingEndpointURL(uri);
      assert.equal(url, 'wss://foobar/signal');
    });
  });
});
