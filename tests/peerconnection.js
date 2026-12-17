const sinon = require('sinon');
const assert = require('assert');
const PeerConnection = require('./../lib/twilio/rtc/peerconnection').default;
const Deferred = require('./../lib/twilio/deferred').default;
const util = require('./../lib/twilio/util');

const root = global;

describe('PeerConnection', () => {
  let log;

  beforeEach(() => {
    log = {
      debug: sinon.stub(),
      error: sinon.stub(),
      info: sinon.stub(),
      warn: sinon.stub(),
    };
  });

  context('PeerConnection.prototype.openDefaultDeviceWithConstraints', () => {
    const METHOD = PeerConnection.prototype.openDefaultDeviceWithConstraints;
    const USER_MEDIA_RESULT = { processed: null, processor: null, raw: 'foobar' };
    const INPUT_TRACKS_FROM_STREAM = '_setInputTracksFromStream';
    const EXPECTED_ERROR = new Error('foobar');

    let context = null;
    let toTest = null;

    beforeEach(() => {
      context = {
        status: 'connecting',
        stream: 'app stream',
        _log: { info: sinon.stub() },
        _shouldManageStream: true,
        _setInputTracksFromStream: sinon.stub().returns(Promise.resolve(INPUT_TRACKS_FROM_STREAM)),
        _audioHelper: {
          _adoptDefaultInputDeviceStream: sinon.stub(),
          _localProcessor: null,
          _openDefaultDeviceWithConstraints: sinon.stub().returns(Promise.resolve(USER_MEDIA_RESULT)),
          _stopDefaultInputDeviceStream: sinon.stub(),
        },
      };
      toTest = METHOD.bind(context);
    });

    it('Should resolve when _setInputTracksFromStream resolves', done => {
      toTest({not: 'is random'}).then(stream => {
        assert(context._setInputTracksFromStream.calledOn(context));
        assert(context._setInputTracksFromStream.calledWithExactly(false, USER_MEDIA_RESULT.raw));
        assert(context._audioHelper._openDefaultDeviceWithConstraints.calledWithExactly({not: 'is random'}));
        assert(context._audioHelper._openDefaultDeviceWithConstraints.calledBefore(context._setInputTracksFromStream));
        assert.deepStrictEqual(INPUT_TRACKS_FROM_STREAM, stream);
        assert.strictEqual(context._openedInput, USER_MEDIA_RESULT);
        sinon.assert.calledOnceWithExactly(context._audioHelper._adoptDefaultInputDeviceStream, USER_MEDIA_RESULT);
      }).then(done).catch(done);
    });

    it('Should adopt and own the stream only after _setInputTracksFromStream released the previous one', () => {
      context._openedInput = 'previous input';
      let ownedDuringSwap;
      context._setInputTracksFromStream = sinon.spy(() => {
        ownedDuringSwap = context._openedInput;
        sinon.assert.notCalled(context._audioHelper._adoptDefaultInputDeviceStream);
        // As _stopStream does.
        context._openedInput = null;
        return Promise.resolve(INPUT_TRACKS_FROM_STREAM);
      });
      return toTest().then(() => {
        assert.strictEqual(ownedDuringSwap, 'previous input');
        assert.strictEqual(context._openedInput, USER_MEDIA_RESULT);
      });
    });

    [
      ['the call is closed', ctx => { ctx.status = 'closed'; }],
      ['the app owns the stream', ctx => { ctx._shouldManageStream = false; }],
    ].forEach(([when, setup]) => {
      it(`Should release a late result without installing it when ${when}`, () => {
        setup(context);
        return toTest().then(result => {
          sinon.assert.calledOnceWithExactly(context._audioHelper._stopDefaultInputDeviceStream, USER_MEDIA_RESULT);
          sinon.assert.notCalled(context._audioHelper._adoptDefaultInputDeviceStream);
          sinon.assert.notCalled(context._setInputTracksFromStream);
          assert.strictEqual(context._openedInput, undefined);
          assert.strictEqual(result, 'app stream');
        });
      });
    });

    it('Should send the processed stream when there is one', async () => {
      const input = { processed: 'processed', processor: 'processor', raw: 'raw' };
      context._audioHelper._localProcessor = 'processor';
      context._audioHelper._openDefaultDeviceWithConstraints.returns(Promise.resolve(input));
      await toTest();
      sinon.assert.calledOnceWithExactly(context._setInputTracksFromStream, false, 'processed');
    });

    it('Should open again when the local processor changed while opening', async () => {
      context._audioHelper._localProcessor = 'other processor';
      context.openDefaultDeviceWithConstraints = sinon.stub().returns(Promise.resolve('reopened'));
      const result = await toTest('constraints');
      assert.strictEqual(result, 'reopened');
      sinon.assert.calledOnceWithExactly(context.openDefaultDeviceWithConstraints, 'constraints');
      sinon.assert.calledOnceWithExactly(context._audioHelper._stopDefaultInputDeviceStream, USER_MEDIA_RESULT);
      sinon.assert.notCalled(context._setInputTracksFromStream);
    });

    it('Should keep the current input when the swap rejects the new stream', async () => {
      context._openedInput = 'current input';
      context._setInputTracksFromStream.returns(Promise.reject(EXPECTED_ERROR));
      await assert.rejects(toTest(), EXPECTED_ERROR);
      sinon.assert.calledOnceWithExactly(context._audioHelper._stopDefaultInputDeviceStream, USER_MEDIA_RESULT);
      sinon.assert.notCalled(context._audioHelper._adoptDefaultInputDeviceStream);
      assert.strictEqual(context._openedInput, 'current input');
    });

    it('Should keep the switched stream when the default request fails after setInputDevice', async () => {
      context._shouldManageStream = false;
      context._log.warn = sinon.stub();
      context._audioHelper._openDefaultDeviceWithConstraints.returns(Promise.reject(EXPECTED_ERROR));
      assert.strictEqual(await toTest('constraints'), 'app stream');
      sinon.assert.notCalled(context._setInputTracksFromStream);
    });

    it('Should reject when openDefaultDeviceWithConstraints rejects for a closed call', async () => {
      context.status = 'closed';
      context._shouldManageStream = false;
      context._audioHelper._openDefaultDeviceWithConstraints.returns(Promise.reject(EXPECTED_ERROR));
      await assert.rejects(toTest('constraints'), EXPECTED_ERROR);
    });

    it('Should reject when openDefaultDeviceWithConstraints rejects', done => {
      context._audioHelper._openDefaultDeviceWithConstraints.returns(Promise.reject(EXPECTED_ERROR));
      toTest('constraints').catch(aError => {
        assert.equal(aError.message, EXPECTED_ERROR.message);
        assert.equal(context._setInputTracksFromStream.called, false);
        assert(context._audioHelper._openDefaultDeviceWithConstraints.calledWithExactly('constraints'));
      }).then(done).catch(done);
    });

    it('Should reject when setInputTracksFromStream rejects', done => {
      context._setInputTracksFromStream.returns(Promise.reject(EXPECTED_ERROR));
      toTest(undefined).catch(aError => {
        assert.equal(aError.message, EXPECTED_ERROR.message);
        assert(context._setInputTracksFromStream.calledOn(context));
        assert(context._setInputTracksFromStream.calledWithExactly(false, USER_MEDIA_RESULT.raw));
        assert(context._audioHelper._openDefaultDeviceWithConstraints.calledWithExactly(undefined));
      }).then(done).catch(done);
    });
  });

  context('PeerConnection.prototype._onInputDevicesChanged', () => {
    const METHOD = PeerConnection.prototype._onInputDevicesChanged;
    const EXPECTED_ERROR = new Error('foobar');

    let context = null;

    beforeEach(() => {
      context = {
        stream: { getAudioTracks: () => [{ readyState: 'ended' }] },
        _log: log,
        _shouldManageStream: true,
        openDefaultDeviceWithConstraints: sinon.stub().returns(Promise.reject(EXPECTED_ERROR)),
      };
    });

    it('Should log a failure to reopen the lost default input', async () => {
      METHOD.call(context);
      await new Promise(resolve => setTimeout(resolve));
      sinon.assert.calledOnceWithExactly(context.openDefaultDeviceWithConstraints, { audio: true });
      sinon.assert.calledOnceWithExactly(log.warn, sinon.match.string, EXPECTED_ERROR);
    });
  });

  context('PeerConnection.prototype.setInputTracksFromStream', () => {
    const METHOD = PeerConnection.prototype.setInputTracksFromStream;
    const INPUT_TRACK_FROM_STATE = 'setInputTracksFromStream';

    let context = null;
    let toTest = null;

    beforeEach(() => {
      context = {
        _inputSwap: 0,
        _setInputTracksFromStream: sinon.stub().returns(Promise.resolve(INPUT_TRACK_FROM_STATE)),
        _shouldManageStream: 'before'
      };
      toTest = METHOD.bind(context);
    });

    it('Should resolve and set _shouldManageStream to false when _setInputTracksFromStream resolves', done => {
      toTest({arg: 'val'}).then(() => {
        assert(context._setInputTracksFromStream.calledOn(context));
        assert(context._setInputTracksFromStream.calledWithExactly(true, {arg: 'val'}));
        assert.strictEqual(context._shouldManageStream, false);
      }).then(done).catch(done);
    });

    it('Should stop managing the stream before the swap settles', () => {
      let managedDuringSwap;
      context._setInputTracksFromStream = sinon.spy(() => {
        managedDuringSwap = context._shouldManageStream;
        return Promise.resolve();
      });
      return toTest({arg: 'val'}).then(() => {
        assert.strictEqual(managedDuringSwap, false);
      });
    });

    it('Should not restore _shouldManageStream when a later swap started before this one rejected', async () => {
      let rejectFirst;
      context._setInputTracksFromStream.onFirstCall().returns(new Promise((_, reject) => { rejectFirst = reject; }));
      const first = toTest({arg: 'first'});
      await toTest({arg: 'second'});
      rejectFirst(new Error('first swap failed'));
      await assert.rejects(first, /first swap failed/);
      assert.strictEqual(context._shouldManageStream, false);
    });

    it('setInputTracksFromStream rejects', done => {
      context._setInputTracksFromStream.returns(Promise.reject(INPUT_TRACK_FROM_STATE));
      toTest({arg: 'val'}).catch(() => {
        assert(context._setInputTracksFromStream.calledOn(context));
        assert(context._setInputTracksFromStream.calledWithExactly(true, {arg: 'val'}));
        assert.equal(context._shouldManageStream, 'before');
      }).then(done).catch(done);
    });
  });

  context('PeerConnection.prototype._setInputTracksFromStream', () => {
    const METHOD = PeerConnection.prototype._setInputTracksFromStream;
    const STREAM = { id: 1 };

    let newStream = null;
    let context = null;
    let toTest = null;

    beforeEach(() => {
      newStream = { getAudioTracks: sinon.stub().returns(['foo']), id: 2 };
      context = {
        stream: STREAM,
        mute: sinon.stub(),
        _closed: new Deferred(),
        _sender: {},
        _stopStream: sinon.stub(),
      };
      toTest = METHOD.bind(context);
    });

    it('Should reject when stream is null', done => {
      toTest(false, null).catch(aError => {
        assert.equal(aError.message, 'Can not set input stream to null while in a call');
      }).then(done).catch(done);
    });

    it('Should reject when stream has no audio tracks', done => {
      newStream = { getAudioTracks: sinon.stub().returns([]), id: 2 };
      toTest(false, newStream).catch(aError => {
        assert(newStream.getAudioTracks.calledOnce);
        assert(newStream.getAudioTracks.calledWithExactly());
        assert.equal(aError.message, 'Supplied input stream has no audio tracks');
      }).then(done).catch(done);
    });

    it('Should replace tracks before returning the new stream', done => {
      const replaceTrackCb = sinon.stub();
      context._updateInputStreamSource = sinon.stub();
      context._sender.replaceTrack = () => ({ then: (cb) => {
        replaceTrackCb();
        return cb();
      }})

      toTest(false, newStream).then((result) => {
        assert(context._updateInputStreamSource.calledOnce);
        assert(replaceTrackCb.calledOnce);
        assert.strictEqual(result.id, newStream.id);
      }).then(done).catch(done);
    });

    it('Should not swap the stream when the call closed while replaceTrack resolved', () => {
      context._updateInputStreamSource = sinon.stub();
      context._sender.replaceTrack = sinon.spy(() => {
        context.status = 'closed';
        context.stream = null;
        return Promise.resolve();
      });
      return toTest(false, newStream).then(result => {
        assert.strictEqual(result, null);
        assert.strictEqual(context.stream, null);
        sinon.assert.notCalled(context._updateInputStreamSource);
      });
    });

    it('Should resolve without swapping the stream when the call closed while replaceTrack never settles', () => {
      context._updateInputStreamSource = sinon.stub();
      context._sender.replaceTrack = sinon.spy(() => {
        context.status = 'closed';
        context.stream = null;
        context._closed.resolve();
        return new Promise(() => {});
      });
      return toTest(false, newStream).then(result => {
        assert.strictEqual(result, null);
        assert.strictEqual(context.stream, null);
        sinon.assert.notCalled(context._updateInputStreamSource);
      });
    });

    describe('when replaceTrack rejects', () => {
      const ERROR = new Error('The peer connection is closed.');

      beforeEach(() => {
        context._log = { info: sinon.stub() };
        context._updateInputStreamSource = sinon.stub();
        context._sender.replaceTrack = sinon.stub().rejects(ERROR);
      });

      it('Should resolve without swapping the stream when the call closed meanwhile', () => {
        context._sender.replaceTrack = sinon.spy(() => {
          context.status = 'closed';
          context.stream = null;
          return Promise.reject(ERROR);
        });
        return toTest(false, newStream).then(result => {
          assert.strictEqual(result, null);
          assert.strictEqual(context.stream, null);
          sinon.assert.notCalled(context._updateInputStreamSource);
        });
      });

      it('Should reject when the call is still open', () => {
        context.status = 'open';
        return toTest(false, newStream).then(() => {
          throw new Error('Expected a rejection');
        }, error => {
          assert.strictEqual(error, ERROR);
          assert.strictEqual(context.stream, STREAM);
          sinon.assert.notCalled(context._updateInputStreamSource);
        });
      });
    });
    
    it('Should call this.options.MediaStream if provided, and stream provided', done => {
      const mediaStream = sinon.stub().returns({
        addTrack: sinon.stub()
      });
      context = {
        stream: STREAM,
        mute: sinon.stub(),
        _closed: new Deferred(),
        _sender: {},
        _stopStream: sinon.stub(),
        options: {
          MediaStream: mediaStream,
        },
      };
      toTest = METHOD.bind(context);
      
      const replaceTrackCb = sinon.stub();
      context._updateInputStreamSource = sinon.stub();
      context._sender.replaceTrack = () => ({ then: (cb) => {
        replaceTrackCb();
        return cb();
      }})
      
      toTest(true, newStream).then(() => {
        assert(mediaStream.calledOnce);
        assert(context._updateInputStreamSource.calledOnce);
      }).then(done).catch(done);
    });

    it('Should call this.options.MediaStream if provided, and stream NOT provided', done => {
      const mediaStream = sinon.stub().returns({
        addTrack: sinon.stub()
      });
      context = {
        mute: sinon.stub(),
        options: {
          MediaStream: mediaStream,
        },
      };
      toTest = METHOD.bind(context);
      
      toTest(true, newStream).then(() => {
        assert(mediaStream.calledOnce);
      }).then(done).catch(done);
    });

    describe('when there is no RTCPeerConnection yet', () => {
      beforeEach(() => {
        context = {
          stream: STREAM,
          mute: sinon.stub(),
          version: null,
          _stopStream: sinon.stub(),
          options: { MediaStream: sinon.stub().returns({ addTrack: sinon.stub(), id: 3 }) },
        };
        toTest = METHOD.bind(context);
      });

      it('Should swap a managed default stream for the app stream', () => {
        return toTest(true, newStream).then(result => {
          sinon.assert.calledOnce(context._stopStream);
          assert.strictEqual(result.id, 3);
          assert.strictEqual(context.stream.id, 3);
        });
      });
    });
  });

  context('PeerConnection.prototype.close', () => {
    const METHOD = PeerConnection.prototype.close;

    let context = null;
    let toTest = null;
    let stream = null;
    let pc = null;

    beforeEach(() => {
      pc = {
        signalingState: 'open',
        close: sinon.spy(),
      };
      stream = {
        name: 'this is a stream'
      };
      context = {
        _audioHelper: {
          _destroyRemoteProcessedStream: sinon.stub()
        },
        _audioProcessorEventObserver: {
          removeListener: sinon.stub()
        },
        _onAudioProcessorAdded: sinon.stub(),
        _onAudioProcessorRemoved: sinon.stub(),
        _onAnswer: 'this is on answer',
        _removeAudioOutputs: sinon.stub(),
        _shouldManaageStream: true,
        _stopIceGatheringTimeout: sinon.stub(),
        _stopIceRestartTimeout: sinon.stub(),
        _stopStream: sinon.stub(),
        _mediaStreamSource: {
          disconnect: sinon.stub()
        },
        _inputAnalyser: {
          disconnect: sinon.stub()
        },
        _outputAnalyser: {
          disconnect: sinon.stub()
        },
        onclose: sinon.spy(),
        _removeReconnectionListeners: sinon.stub(),
        status: 'open',
        stream,
        pstream: {
          removeListener: sinon.stub()
        },
        mute: sinon.stub(),
        version: {
          pc
        },
        _closed: { resolve: sinon.stub() },
      };
      toTest = METHOD.bind(context);
    });

    describe('dtls transport closed state', () => {
      let transport;

      beforeEach(() => {
        transport = { state: 'connected' };
        context.getRTCDtlsTransport = sinon.stub().returns(transport);
        context._log = log;
        context._reportDtlsTransportState = PeerConnection.prototype._reportDtlsTransportState;
        context.ondtlstransportstatechange = sinon.stub();
        PeerConnection.prototype._setupRTCDtlsTransportListener.call(context);
        context.ondtlstransportstatechange.resetHistory();
      });

      it('Should report closed when the browser fires no statechange on close', () => {
        toTest();
        sinon.assert.calledOnce(context.ondtlstransportstatechange);
        sinon.assert.calledWithExactly(context.ondtlstransportstatechange, 'closed');
      });

      it('Should report closed once when the browser fires statechange on close', () => {
        pc.close = sinon.spy(() => {
          transport.state = 'closed';
          transport.onstatechange();
        });
        toTest();
        sinon.assert.calledOnce(context.ondtlstransportstatechange);
        sinon.assert.calledWithExactly(context.ondtlstransportstatechange, 'closed');
      });

      it('Should report closed once when the browser fires statechange after close', () => {
        pc.close = sinon.spy(() => { transport.state = 'closed'; });
        toTest();
        transport.onstatechange();
        sinon.assert.calledOnce(context.ondtlstransportstatechange);
      });

      it('Should not call a statechange handler the SDK did not install', () => {
        const foreignHandler = sinon.stub();
        transport.onstatechange = foreignHandler;
        toTest();
        sinon.assert.notCalled(foreignHandler);
      });

      it('Should report closed when the RTCPeerConnection was already closed', () => {
        pc.signalingState = 'closed';
        toTest();
        sinon.assert.notCalled(pc.close);
        sinon.assert.calledOnce(context.ondtlstransportstatechange);
        sinon.assert.calledWithExactly(context.ondtlstransportstatechange, 'closed');
      });

      it('Should not report closed when no dtls state was reported', () => {
        context._dtlsTransportState = null;
        toTest();
        sinon.assert.notCalled(context.ondtlstransportstatechange);
        assert.strictEqual(context.status, 'closed');
      });
    });

    it('Should stop everything, removeListeners, disconnect analysers, close sockets, etc..', () => {
      toTest();
      assert(context._outputAnalyser.disconnect.calledOnce);
      assert(context._outputAnalyser.disconnect.calledWithExactly());
      assert(context._inputAnalyser.disconnect.calledOnce);
      assert(context._inputAnalyser.disconnect.calledWithExactly());
      assert(context._mediaStreamSource.disconnect.calledOnce);
      assert(context._mediaStreamSource.disconnect.calledWithExactly());
      assert(context._stopStream.calledOnce);
      assert(context._audioHelper._destroyRemoteProcessedStream.calledOnce);
      assert(context._audioProcessorEventObserver.removeListener.calledWithExactly('add', context._onAudioProcessorAdded));
      assert(context._audioProcessorEventObserver.removeListener.calledWithExactly('remove', context._onAudioProcessorRemoved));
      assert(context.mute.calledWithExactly(false));
      assert(context._removeReconnectionListeners.calledOnce);
      sinon.assert.calledOnce(context._stopIceRestartTimeout);
      assert(pc.close.calledOnce);
      assert(pc.close.calledWithExactly());
      assert(context.onclose.calledOnce);
      assert(context.onclose.calledWithExactly());
      assert.strictEqual(context.stream, null);
      assert.strictEqual(context.version.pc, null);
      assert.strictEqual(context.status, 'closed');
      sinon.assert.calledOnce(context._closed.resolve);
    });

    it('Should do nothing on a repeat close', () => {
      toTest();
      toTest();
      assert(context._stopStream.calledOnce);
      assert(context._audioHelper._destroyRemoteProcessedStream.calledOnce);
      assert(context.onclose.calledOnce);
    });

    it('Should stop everything what is available with minimum context', () => {
      context.version = false;
      context.stream = false;
      context.pstream = false;
      context._mediaStreamSource = false;
      context._inputAnalyser = false;
      context._outputAnalyser = false;
      toTest();
      assert(context.onclose.calledOnce);
      assert(context.onclose.calledWithExactly());
      assert.strictEqual(context.stream, null);
      assert.strictEqual(context.version, false);
      assert.strictEqual(context.status, 'closed');
    });

    it('Should release the opened input when there is no stream', () => {
      context.stream = null;
      context._openedInput = 'opened input';
      toTest();
      assert(context._stopStream.calledOnce);
    });

    it('Should stop everything what is available with _outputAnalyser', () => {
      context.version = false;
      context.stream = false;
      context.pstream = false;
      context._mediaStreamSource = false;
      context._inputAnalyser = false;
      toTest();
      assert(context.onclose.calledOnce);
      assert(context.onclose.calledWithExactly());
      assert.strictEqual(context.stream, null);
      assert.strictEqual(context.version, false);
      assert.strictEqual(context.status, 'closed');
      assert(context._outputAnalyser.disconnect.calledOnce);
      assert(context._outputAnalyser.disconnect.calledWithExactly());
    });

    it('Should stop everything what is available with _inputAnalyser', () => {
      context.version = false;
      context.stream = false;
      context.pstream = false;
      context._mediaStreamSource = false;
      context._outputAnalyser = false;
      toTest();
      assert(context.onclose.calledOnce);
      assert(context.onclose.calledWithExactly());
      assert.strictEqual(context.stream, null);
      assert.strictEqual(context.version, false);
      assert.strictEqual(context.status, 'closed');
      assert(context._inputAnalyser.disconnect.calledOnce);
      assert(context._inputAnalyser.disconnect.calledWithExactly());
    });

    it('Should stop everything what is available with _mediaStreamSource', () => {
      context.version = false;
      context.stream = false;
      context.pstream = false;
      context._inputAnalyser = false;
      context._outputAnalyser = false;
      toTest();
      assert(context.onclose.calledOnce);
      assert(context.onclose.calledWithExactly());
      assert.strictEqual(context.stream, null);
      assert.strictEqual(context.version, false);
      assert.strictEqual(context.status, 'closed');
      assert(context._mediaStreamSource.disconnect.calledOnce);
      assert(context._mediaStreamSource.disconnect.calledWithExactly());
    });

    it('Should stop everything what is available with pstream', () => {
      context.version = false;
      context.stream = false;
      context._mediaStreamSource = false;
      context._inputAnalyser = false;
      context._outputAnalyser = false;
      toTest();
      assert(context.onclose.calledOnce);
      assert(context.onclose.calledWithExactly());
      assert.strictEqual(context.stream, null);
      assert.strictEqual(context.version, false);
      assert.strictEqual(context.status, 'closed');
      assert(context._removeReconnectionListeners.calledOnce);
    });

    it('Should stop everything what is available with stream', () => {
      context.version = false;
      context.pstream = false;
      context._mediaStreamSource = false;
      context._inputAnalyser = false;
      context._outputAnalyser = false;
      toTest();
      assert(context.onclose.calledOnce);
      assert(context.mute.calledWithExactly(false));
      assert(context.onclose.calledWithExactly());
      assert.strictEqual(context.stream, null);
      assert.strictEqual(context.version, false);
      assert.strictEqual(context.status, 'closed');
      assert(context._stopStream.calledOnce);
    });

    it('Should stop everything what is available with stream and _shouldManaageStream as false', () => {
      context._shouldManaageStream = false;
      context.version = false;
      context.pstream = false;
      context._mediaStreamSource = false;
      context._inputAnalyser = false;
      context._outputAnalyser = false;
      toTest();
      assert(context.onclose.calledOnce);
      assert(context.mute.calledWithExactly(false));
      assert(context.onclose.calledWithExactly());
      assert.strictEqual(context.stream, null);
      assert.strictEqual(context.version, false);
      assert.strictEqual(context.status, 'closed');
    });

    it('Should stop everything what is available with version', () => {
      context.stream = false;
      context.pstream = false;
      context._mediaStreamSource = false;
      context._inputAnalyser = false;
      context._outputAnalyser = false;
      toTest();
      assert(context.onclose.calledOnce);
      assert(context.onclose.calledWithExactly());
      assert.strictEqual(context.stream, null);
      assert.strictEqual(context.status, 'closed');
      assert.strictEqual(context.version.pc, null);
      assert(pc.close.calledOnce);
      assert(pc.close.calledWithExactly());
    });

    it('Should stop everything what is available with version and signaling state is closed', () => {
      pc.signalingState = 'closed';
      context.stream = false;
      context.pstream = false;
      context._mediaStreamSource = false;
      context._inputAnalyser = false;
      context._outputAnalyser = false;
      toTest();
      assert(context.onclose.calledOnce);
      assert(context.onclose.calledWithExactly());
      assert.strictEqual(context.stream, null);
      assert.strictEqual(context.status, 'closed');
      assert.strictEqual(context.version.pc, null);
      assert.equal(pc.close.called, false);
    });
  });

  context('PeerConnection.prototype.answerIncomingCall', () => {
    const METHOD = PeerConnection.prototype.answerIncomingCall;
    const EXPECTED_ERROR = {disconnect: true, info: {code: 31000, message: 'Error creating the answer: error message'}};
    const eCallSid = 'callSid';
    const eSDP = 'sdp';
    const eIceServers = 'iceServers';

    let context = null;
    let version = null;
    let callback = null;
    let toTest = null;

    beforeEach(() => {
      callback = sinon.stub();
      version = {
        processSDP: sinon.stub(),
        pc: 'peer connection',
        getSDP: sinon.stub()
      };
      context = {
        _initializeMediaStream: sinon.stub(),
        _log: { info: sinon.stub() },
        _maybeSetIceAggressiveNomination: (sdp) => sdp,
        _setEncodingParameters: sinon.stub(),
        _setupRTCDtlsTransportListener: sinon.stub(),
        callSid: null,
        options: { dscp: true },
        version,
        status: 'closed',
        onerror: sinon.stub(),
        pstream: {
          answer: sinon.stub()
        }
      };
      toTest = METHOD.bind(
        context,
        eCallSid,
        eSDP,
        eIceServers,
        callback
      );
    });

    it('Should not call processSDP when failed to initialize streams', () => {
      context._initializeMediaStream.returns(false);
      toTest();
      assert(context._initializeMediaStream.calledWithExactly(eIceServers));
      assert.equal(version.processSDP.called, false);
    });

    it('Should call enable aggressive nomination when succeeded to initialize streams', () => {
      const sdp = 'foo';
      context._initializeMediaStream.returns(true);
      context._maybeSetIceAggressiveNomination = sinon.stub().returns(sdp);
      version.processSDP.callsArgWith(4);
      toTest();
      assert.equal(context._answerSdp, sdp);
      sinon.assert.calledWithExactly(context._maybeSetIceAggressiveNomination, eSDP);
    });

    it('Should call processSDP when succeeded to initialize streams', () => {
      context._initializeMediaStream.returns(true);
      version.processSDP.callsArgWith(4);
      toTest();
      assert(context._initializeMediaStream.calledWithExactly(eIceServers));
      assert(version.processSDP.calledOnce);
      assert(version.processSDP.calledWithExactly(undefined, undefined, eSDP, {audio: true}, sinon.match.func, sinon.match.func));
      assert.equal(callback.called, false);
      sinon.assert.notCalled(context._setupRTCDtlsTransportListener);
    });

    it('Should call onMediaStarted callback when processSDP success callback called and status is not closed', () => {
      const sdp1 = 'sdp1';
      context._initializeMediaStream.returns(true);
      version.getSDP.returns(sdp1);
      version.processSDP.callsArgWith(4);
      context.status = false;
      toTest();
      assert(context._initializeMediaStream.calledWithExactly(eIceServers));
      assert(context.pstream.answer.calledWithExactly(sdp1, eCallSid));
      assert(context.pstream.answer.calledOn(context.pstream));
      assert(version.processSDP.calledOnce);
      assert(version.processSDP.calledWithExactly(undefined, undefined, eSDP, {audio: true}, sinon.match.func, sinon.match.func));
      assert(version.getSDP.calledWithExactly());
      assert(version.getSDP.calledOn(version));
      assert.equal(context._setEncodingParameters.callCount, 1);
      sinon.assert.calledWith(context._setEncodingParameters, true);
      sinon.assert.calledOnce(context._setupRTCDtlsTransportListener);
      assert(callback.calledWithExactly(version.pc));
      assert.equal(context.onerror.called, false);
    });

    it('Should not call onerror when processSDP fails after the call is closed', () => {
      context._initializeMediaStream.returns(true);
      version.processSDP.callsArgWith(5, new Error('error message'));
      toTest();
      sinon.assert.notCalled(context.onerror);
    });

    it('Should call onerror event when processSDP error callback is called and returns error object', () => {
      const error = new Error('error message');
      const expectedError = {
        disconnect: true,
        info: {code: 31000, message: 'Error creating the answer: error message'},
      };
      context._initializeMediaStream.returns(true);
      context.status = 'connecting';
      version.processSDP.callsArgWith(5, error);
      toTest();
      assert(context._initializeMediaStream.calledWithExactly(eIceServers));
      assert(version.processSDP.calledOnce);
      assert(context.onerror.calledWithMatch(expectedError));

      const rVal = context.onerror.firstCall.args[0];
      assert.equal(rVal.info.twilioError.code, 53402);

      assert(version.processSDP.calledWithExactly(undefined, undefined, eSDP, {audio: true}, sinon.match.func, sinon.match.func));
      assert.equal(context.pstream.answer.called, false);
      assert.equal(version.getSDP.called, false);
      assert.equal(callback.called, false);
      sinon.assert.notCalled(context._setupRTCDtlsTransportListener);
    });

    it('Should call onerror event when processSDP error callback is called and returns error message', () => {
      context._initializeMediaStream.returns(true);
      context.status = 'connecting';
      version.processSDP.callsArgWith(5, 'error message');
      toTest();
      assert(context._initializeMediaStream.calledWithExactly(eIceServers));
      assert(version.processSDP.calledOnce);
      assert(context.onerror.calledWithMatch(EXPECTED_ERROR));

      const rVal = context.onerror.firstCall.args[0];
      assert.equal(rVal.info.twilioError.code, 53402);

      assert(version.processSDP.calledWithExactly(undefined, undefined, eSDP, {audio: true}, sinon.match.func, sinon.match.func));
      assert.equal(context.pstream.answer.called, false);
      assert.equal(version.getSDP.called, false);
      sinon.assert.notCalled(context._setEncodingParameters);
      assert.equal(callback.called, false);
      sinon.assert.notCalled(context._setupRTCDtlsTransportListener);
    });

    it('Should call callback for each success callback processSDP calls', () => {
      context._initializeMediaStream.returns(true);
      version.getSDP.returns('sdp');
      context.status = false;
      toTest();
      version.processSDP.callArg(4);
      version.processSDP.callArg(4);
      assert(callback.calledWithExactly(version.pc));
      assert(callback.calledTwice);
      assert.equal(context.onerror.called, false);
      sinon.assert.calledTwice(context._setupRTCDtlsTransportListener);
    });

    it('Should call onerror for each error callback processSDP calls', () => {
      context._initializeMediaStream.returns(true);
      context.status = 'connecting';
      version.getSDP.returns('sdp');
      toTest();
      version.processSDP.callArg(5, new Error('error message'));
      version.processSDP.callArg(5, new Error('error message'));
      assert(context.onerror.calledWithMatch(EXPECTED_ERROR));

      const rVal = context.onerror.firstCall.args[0];
      assert.equal(rVal.info.twilioError.code, 53402);

      assert(context.onerror.calledTwice);
      assert.equal(callback.called, false);
      sinon.assert.notCalled(context._setupRTCDtlsTransportListener);
    });

  });

  context('PeerConnection.prototype._initializeMediaStream', () => {
    const METHOD = PeerConnection.prototype._initializeMediaStream;

    it('Should disconnect with an error when the RTCPeerConnection cannot be created', () => {
      const error = new Error('invalid rtcConfiguration');
      const context = {
        onerror: sinon.stub(),
        pstream: { status: 'connected' },
        status: 'connecting',
        _setupChannel: sinon.stub(),
        _setupPeerConnection: sinon.stub().throws(error),
      };
      assert.strictEqual(METHOD.call(context, 'rtcConfiguration'), false);
      sinon.assert.calledOnce(context.onerror);
      const { disconnect, info } = context.onerror.args[0][0];
      assert.strictEqual(disconnect, true);
      assert.strictEqual(info.twilioError.code, 31000);
      assert.strictEqual(info.twilioError.originalError, error);
      sinon.assert.notCalled(context._setupChannel);
    });
  });

  context('PeerConnection.prototype._removeReconnectionListeners', () => {
    const METHOD = PeerConnection.prototype._removeReconnectionListeners;

    let context;
    let pstream;
    let toTest;

    beforeEach(() => {
      pstream = {
        removeListener: sinon.stub()
      };
      context = {
        pstream,
        _onAnswerOrRinging: sinon.stub(),
        _onHangup: sinon.stub(),
        _removeReconnectionListeners: sinon.stub()
      };
      toTest = METHOD.bind(context);
    });

    it('Should remove reconnection listeners', () => {
      toTest();
      assert(pstream.removeListener.calledWithExactly('answer', context._onAnswerOrRinging));
      assert(pstream.removeListener.calledWithExactly('hangup', context._onHangup));
    });
  });

  context('PeerConnection.prototype.iceRestart', () => {
    const METHOD = PeerConnection.prototype.iceRestart;
    const SDP = 'sdp';
    const CALLSID = 'callsid';

    let context;
    let options;
    let pstream;
    let toTest;
    let version;

    beforeEach(() => {
      version = {
        createOffer: sinon.stub().returns({then: (cb) => {
          cb();
          return {
            catch: (cb) => {}
          }
        }}),
        getSDP: () => SDP,
        pc: {
          signalingState: 'have-local-offer'
        },
        processAnswer: sinon.stub().callsFake(() => {}),
      };
      options = {};
      pstream = {
        on: sinon.stub(),
        reinvite: sinon.stub()
      };
      context = {
        callSid: CALLSID,
        codecPreferences: ['opus'],
        _log: log,
        onerror: sinon.stub(),
        options,
        pstream,
        _isIceRestarting: false,
        _removeReconnectionListeners: sinon.stub(),
        _startIceRestartTimeout: sinon.stub(),
        _stopIceRestartTimeout: sinon.stub(),
        version
      };
      toTest = METHOD.bind(context);
      wait = () => new Promise(r => setTimeout(r, 0));
    });

    it('Should call createOffer with iceRestart flag', () => {
      toTest();
      return wait().then(() => {
        assert(version.createOffer.calledWithExactly(undefined, {iceRestart: true}));
      });
    });

    it('Should reset hasIceCandidates flag before ICE restart', () => {
      context._hasIceCandidates = true;
      toTest();
      assert(!context._hasIceCandidates)
      return wait().then(() => {
        sinon.assert.calledOnce(version.createOffer);
      });
    });

    it('Should publish reinvite', () => {
      toTest();
      return wait().then(() => {
        assert(!context._removeReconnectionListeners.notCalled);
        assert(pstream.reinvite.calledWithExactly(SDP, CALLSID));
      });
    });

    it('Should call onfailed on createOffer fail', () => {
      version.createOffer = sinon.stub().returns(Promise.reject('foo'));
      context.onfailed = sinon.stub();
      toTest();
      return wait().then(() => {
        sinon.assert.calledWithExactly(context.onfailed, 'foo');
      });
    });

    it('Should release handlers if reinvite fail', () => {
      toTest();
      context._onHangup();
      return wait().then(() => {
        assert(!context._removeReconnectionListeners.notCalled);
      });
    });

    it('Should release handlers if sdp is missing', () => {
      toTest();
      context._onAnswerOrRinging({});
      return wait().then(() => {
        sinon.assert.notCalled(version.processAnswer);
        assert(!context._removeReconnectionListeners.notCalled);
      });
    });

    it('Should release handlers if there is no local offer', () => {
      version.pc.signalingState = 'stable';
      toTest();
      context._onAnswerOrRinging({ sdp: SDP });
      return wait().then(() => {
        sinon.assert.notCalled(version.processAnswer);
        assert(!context._removeReconnectionListeners.notCalled);
      });
    });

    it('Should set aggressive nomination before ICE restart', () => {
      const sdp = 'foo';
      context._maybeSetIceAggressiveNomination = sinon.stub().returns(sdp);
      toTest();
      context._onAnswerOrRinging({ sdp: 'bar' });
      return wait().then(() => {
        sinon.assert.calledWith(context.version.processAnswer, context.codecPreferences, sdp);
        sinon.assert.calledWith(context._maybeSetIceAggressiveNomination, 'bar');
        assert.equal(context._answerSdp, sdp);
      });
    });

    it('Should start the restart timeout', () => {
      toTest();
      sinon.assert.calledOnce(context._startIceRestartTimeout);
    });

    it('Should not restart once closed', () => {
      context.status = 'closed';
      toTest();
      assert(!context._isIceRestarting);
      sinon.assert.notCalled(context._startIceRestartTimeout);
      sinon.assert.notCalled(version.createOffer);
    });

    it('Should not restart while a restart is in progress, and keep the request', () => {
      toTest();
      toTest();
      assert(context._isIceRestartPending);
      return wait().then(() => {
        sinon.assert.calledOnce(version.createOffer);
        sinon.assert.calledOnce(pstream.reinvite);
        sinon.assert.calledOnce(context._startIceRestartTimeout);
      });
    });

    it('Should drop the last restart\'s listeners and pending request when it starts', () => {
      context._isIceRestartPending = true;
      toTest();
      assert(!context._isIceRestartPending);
      sinon.assert.callOrder(context._removeReconnectionListeners, version.createOffer);
    });

    it('Should restart the restart timeout when the answer arrives', () => {
      context._maybeSetIceAggressiveNomination = sdp => sdp;
      toTest();
      context._onAnswerOrRinging({ sdp: SDP });
      sinon.assert.calledTwice(context._startIceRestartTimeout);
      sinon.assert.calledOnce(version.processAnswer);
    });

    it('Should end the restart when ICE reconnected before the answer arrives', () => {
      context._maybeSetIceAggressiveNomination = sdp => sdp;
      toTest();
      context._iceState = 'connected';
      context._isIceRestartPending = true;
      context._onAnswerOrRinging({ sdp: SDP });
      sinon.assert.calledOnce(context._startIceRestartTimeout);
      sinon.assert.calledOnce(context._stopIceRestartTimeout);
      assert(!context._isIceRestartPending);
      assert(!context._isIceRestarting);
      sinon.assert.calledOnce(version.processAnswer);
    });

    it('Should restart again once the answer arrives', () => {
      context._maybeSetIceAggressiveNomination = sdp => sdp;
      toTest();
      context._onAnswerOrRinging({ sdp: SDP });
      toTest();
      return wait().then(() => {
        sinon.assert.calledTwice(version.createOffer);
      });
    });

    it('Should restart again once an invalid answer arrives', () => {
      toTest();
      context._onAnswerOrRinging({});
      toTest();
      return wait().then(() => {
        sinon.assert.calledTwice(version.createOffer);
      });
    });

    it('Should restart again after a hangup during the restart', () => {
      toTest();
      context._onHangup();
      toTest();
      return wait().then(() => {
        sinon.assert.calledTwice(version.createOffer);
      });
    });

    it('Should allow a restart and stop the restart timeout when createOffer fails', () => {
      version.createOffer = sinon.stub().returns(Promise.reject('foo'));
      context.onfailed = sinon.stub().callsFake(() => assert(!context._isIceRestarting));
      toTest();
      return wait().then(() => {
        sinon.assert.calledOnce(context.onfailed);
        sinon.assert.calledOnce(context._stopIceRestartTimeout);
      });
    });
  });

  context('PeerConnection.prototype._startIceRestartTimeout', () => {
    const METHOD = PeerConnection.prototype._startIceRestartTimeout;

    let clock;
    let context;
    let isChrome;
    let toTest;

    beforeEach(() => {
      clock = sinon.useFakeTimers(Date.now());
      isChrome = sinon.stub(util, 'isChrome').returns(true);
      context = {
        _isIceRestarting: true,
        _isIceRestartPending: false,
        _iceRestartTimeoutId: null,
        _log: log,
        _removeReconnectionListeners: sinon.stub(),
        iceRestart: sinon.stub(),
        _stopIceRestartTimeout: PeerConnection.prototype._stopIceRestartTimeout,
        onfailed: sinon.stub(),
        version: { pc: { iceConnectionState: 'checking' } },
      };
      toTest = METHOD.bind(context);
    });

    afterEach(() => {
      clock.restore();
      isChrome.restore();
    });

    it('Should end the ICE cycle and free the restart after 15s', () => {
      toTest();
      clock.tick(15001);
      sinon.assert.calledOnceWithExactly(context.onfailed, 'ICE restart did not connect in time.');
      sinon.assert.calledOnce(context._removeReconnectionListeners);
      assert(!context._isIceRestarting);
    });

    it('Should leave a pending restart to the ICE cycle on Chrome', () => {
      context._isIceRestartPending = true;
      toTest();
      clock.tick(15001);
      sinon.assert.calledOnce(context.onfailed);
      sinon.assert.notCalled(context.iceRestart);
      assert(!context._isIceRestartPending);
    });

    it('Should not end the ICE cycle in less than 15s', () => {
      toTest();
      clock.tick(14999);
      sinon.assert.notCalled(context.onfailed);
      assert(context._isIceRestarting);
    });

    it('Should only free the restart when ICE is connected', () => {
      context.version.pc.iceConnectionState = 'connected';
      context._isIceRestartPending = true;
      toTest();
      clock.tick(15001);
      sinon.assert.notCalled(context.onfailed);
      sinon.assert.notCalled(context.iceRestart);
      sinon.assert.notCalled(context._removeReconnectionListeners);
      assert(!context._isIceRestarting);
      assert(!context._isIceRestartPending);
    });

    it('Should only free the restart on browsers other than Chrome', () => {
      isChrome.returns(false);
      toTest();
      clock.tick(15001);
      sinon.assert.notCalled(context.onfailed);
      sinon.assert.notCalled(context.iceRestart);
      sinon.assert.notCalled(context._removeReconnectionListeners);
      assert(!context._isIceRestarting);
    });

    it('Should run a pending restart on browsers other than Chrome', () => {
      isChrome.returns(false);
      context._isIceRestartPending = true;
      context.iceRestart.callsFake(() => assert(!context._isIceRestarting));
      toTest();
      clock.tick(15001);
      sinon.assert.notCalled(context.onfailed);
      sinon.assert.calledOnce(context.iceRestart);
      assert(!context._isIceRestartPending);
    });

    it('Should not end the ICE cycle once stopped', () => {
      toTest();
      context._stopIceRestartTimeout();
      clock.tick(15001);
      sinon.assert.notCalled(context.onfailed);
    });

    it('Should replace a running timeout', () => {
      toTest();
      clock.tick(10000);
      toTest();
      clock.tick(10000);
      sinon.assert.notCalled(context.onfailed);
      clock.tick(5001);
      sinon.assert.calledOnce(context.onfailed);
    });
  });

  context('PeerConnection.prototype.makeOutgoingCall', () => {
    const METHOD = PeerConnection.prototype.makeOutgoingCall;
    const EXPECTED_OFFER_ERROR = {info: {code: 31000, message: 'Error creating the offer: error message'}};
    const EXPECTED_PROCESSING_ERROR = {info: {code: 31000, message: 'Error processing answer: error message'}};
    const ERROR_MESSAGE = 'error message';
    const ERROR = new Error(ERROR_MESSAGE);
    const PAYLOAD = {sdp: 'sdp payload'};
    const CLOSED = 'closed';
    const NOT_CLOSED = 'not closed';

    const eParams = 'params';
    const eCallSid = 'callSid';
    const eIceServers = 'iceServers';
    const eIss = 'this is iss';
    const eSDP = 'sdp';

    let context = null;
    let version = null;
    let callback = null;
    let toTest = null;

    beforeEach(() => {
      callback = sinon.stub();
      version = {
        pc: 'peer connection',
        getSDP: sinon.stub().returns(eSDP),
        createOffer: sinon.stub(),
        processAnswer: sinon.stub()
      };
      context = {
        _initializeMediaStream: sinon.stub().returns(true),
        _maybeSetIceAggressiveNomination: (sdp) => sdp,
        _setEncodingParameters: sinon.stub(),
        _setupRTCDtlsTransportListener: sinon.stub(),
        callSid: null,
        version,
        status: CLOSED,
        onerror: sinon.stub(),
        options: { preflight: true },
        pstream: {
          once: sinon.stub(),
          on: sinon.stub(),
          removeListener: sinon.stub(),
          invite: sinon.stub(),
          reconnect: sinon.stub(),
        },
        device: {
          token: null
        }
      };
      toTest = METHOD.bind(
        context,
        eParams,
        undefined,
        eCallSid,
        eIceServers,
        callback,
      );
    });

    it('Should not call createOffer when failed to initialize streams', () => {
      context._initializeMediaStream.returns(false);
      toTest();
      assert(context._initializeMediaStream.calledWithExactly(eIceServers));
      assert.equal(version.createOffer.called, false);
    });

    it('Should call createOffer when succeeded to initialize streams', () => {
      toTest();
      assert(context._initializeMediaStream.calledWithExactly(eIceServers));
      assert(version.createOffer.calledOnce);
      assert(version.createOffer.calledWithExactly(undefined, {audio: true}, sinon.match.func, sinon.match.func));
      assert.equal(callback.called, false);
      assert(context.pstream.on.calledWithExactly('answer', sinon.match.func));
    });

    it('Should call onOfferSuccess and do nothting when createOffer calls success callback and status is closed', () => {
      version.createOffer.callsArg(2);
      toTest();
      assert(context._initializeMediaStream.calledWithExactly(eIceServers));
      assert(version.createOffer.calledOnce);
      assert(version.createOffer.calledWithExactly(undefined, {audio: true}, sinon.match.func, sinon.match.func));
      assert.equal(callback.called, false);
      assert.equal(context.pstream.invite.called, false);
      assert(context.pstream.on.calledWithExactly('answer', sinon.match.func));
      sinon.assert.notCalled(context._setupRTCDtlsTransportListener);
    });

    it('Should call onOfferSuccess and pstream invite when createOffer calls success callback and status is not closed', () => {
      context.status = 'not closed';
      version.createOffer.callsArg(2);
      toTest();
      assert(context._initializeMediaStream.calledWithExactly(eIceServers));
      assert(version.createOffer.calledOnce);
      assert(version.createOffer.calledWithExactly(undefined, {audio: true}, sinon.match.func, sinon.match.func));
      assert.equal(callback.called, false);
      assert(context.pstream.invite.calledOnce);
      assert(context.pstream.invite.calledWithExactly(eSDP, eCallSid, eParams));
      assert(version.getSDP.calledOnce);
      assert(version.getSDP.calledWithExactly());
      assert(context.pstream.on.calledWithExactly('answer', sinon.match.func));
      sinon.assert.calledOnce(context._setupRTCDtlsTransportListener);
    });

    it('Should call onOfferSuccess and pstream reconnect when createOffer calls success callback and status is not closed', () => {
      context.status = 'not closed';
      version.createOffer.callsArg(2);
      METHOD.call(context, eParams, 'reconnectToken', eCallSid, eIceServers, callback);
      assert(context._initializeMediaStream.calledWithExactly(eIceServers));
      assert(version.createOffer.calledOnce);
      assert(version.createOffer.calledWithExactly(undefined, {audio: true}, sinon.match.func, sinon.match.func));
      assert.equal(callback.called, false);
      assert(context.pstream.reconnect.calledOnce);
      assert(context.pstream.reconnect.calledWithExactly(eSDP, eCallSid, 'reconnectToken'));
      assert(version.getSDP.calledOnce);
      assert(version.getSDP.calledWithExactly());
      assert(context.pstream.on.calledWithExactly('answer', sinon.match.func));
      sinon.assert.calledOnce(context._setupRTCDtlsTransportListener);
    });

    it('Should call onOfferSuccess when createOffer calls success callback and status is not closed and device token is not truthy', () => {
      context.device.token = 'this is device token';
      context.status = NOT_CLOSED;
      version.createOffer.callsArg(2);
      toTest();
      assert(context._initializeMediaStream.calledWithExactly(eIceServers));
      assert(version.createOffer.calledOnce);
      assert(version.createOffer.calledWithExactly(undefined, {audio: true}, sinon.match.func, sinon.match.func));
      assert.equal(callback.called, false);
      assert(context.pstream.invite.calledOnce);
      assert(context.pstream.invite.calledWithExactly(eSDP, eCallSid, eParams));
      assert(version.getSDP.calledOnce);
      assert(version.getSDP.calledWithExactly());
      assert(context.pstream.on.calledWithExactly('answer', sinon.match.func));
    });

    it('Should call onOfferError when createOffer calls error callback with error message', () => {
      version.createOffer.callsArgWith(3, ERROR_MESSAGE);
      toTest();
      assert(context.onerror.calledWithMatch(EXPECTED_OFFER_ERROR));

      const rVal = context.onerror.firstCall.args[0];
      assert.equal(rVal.info.twilioError.code, 53400);

      assert(context.pstream.on.calledWithExactly('answer', sinon.match.func));
    });

    it('Should call onAnswer and set _answerSdp listener when pstream answer event is triggered', () => {
      context.pstream.on.callsArgWith(1, PAYLOAD);
      toTest();
      assert.equal(context._answerSdp, PAYLOAD.sdp);
      assert(context.pstream.on.calledWithExactly('answer', sinon.match.func));
    });

    it('Should enable ice aggressive nomination when status not closed and answer is emitted', () => {
      context.status = NOT_CLOSED;
      context.pstream.on.callsArgWith(1, PAYLOAD);
      context._maybeSetIceAggressiveNomination = sinon.stub();
      toTest();
      sinon.assert.calledWithExactly(context._maybeSetIceAggressiveNomination, PAYLOAD.sdp);
    });

    it('Should call processAnswer when when status not closed and answer is emitted', () => {
      context.status = NOT_CLOSED;
      context.pstream.on.callsArgWith(1, PAYLOAD);
      toTest();
      assert.equal(context._answerSdp, PAYLOAD.sdp);
      assert(context.pstream.on.calledWithExactly('answer', sinon.match.func));
      assert(version.processAnswer.calledWithExactly(undefined, PAYLOAD.sdp, sinon.match.func, sinon.match.func));
      assert(version.processAnswer.calledOn(version));
    });

    it('Should call onerror and proxy error message when processAnswer calls error callback', () => {
      context.status = NOT_CLOSED;
      context.pstream.on.callsArgWith(1, PAYLOAD);
      version.processAnswer.callsArgWith(3, ERROR);
      toTest();
      assert.equal(context._answerSdp, PAYLOAD.sdp);
      assert(context.pstream.on.calledWithExactly('answer', sinon.match.func));
      assert(version.processAnswer.calledWithExactly(undefined, PAYLOAD.sdp, sinon.match.func, sinon.match.func));
      assert(version.processAnswer.calledOn(version));
      assert(context.onerror.calledWithMatch(EXPECTED_PROCESSING_ERROR));
    });

    it('Should call onerror and proxy message when processAnswer calls error callback', () => {
      context.status = NOT_CLOSED;
      context.pstream.on.callsArgWith(1, PAYLOAD);
      version.processAnswer.callsArgWith(3, ERROR_MESSAGE);
      toTest();
      assert.equal(context._answerSdp, PAYLOAD.sdp);
      assert.equal(callback.called, false);
      assert(context.pstream.on.calledWithExactly('answer', sinon.match.func));
      assert(version.processAnswer.calledWithExactly(undefined, PAYLOAD.sdp, sinon.match.func, sinon.match.func));
      assert(version.processAnswer.calledOn(version));
      assert(context.onerror.calledWithMatch(EXPECTED_PROCESSING_ERROR));
      sinon.assert.notCalled(context._setEncodingParameters);
    });

    it('Should call onAnswerSuccess and onMediaStarted with version pc when prcoessAnswer calls success callback', () => {
      context.status = NOT_CLOSED;
      context.pstream.on.callsArgWith(1, PAYLOAD);
      version.processAnswer.callsArgWith(2);
      toTest();
      assert.equal(context.onerror.called, false);
      assert.equal(context._answerSdp, PAYLOAD.sdp);
      assert(context.pstream.on.calledWithExactly('answer', sinon.match.func));
      assert(version.processAnswer.calledWithExactly(undefined, PAYLOAD.sdp, sinon.match.func, sinon.match.func));
      assert(version.processAnswer.calledOn(version));
      assert(callback.calledWithExactly(version.pc));
    });
  });

  context('PeerConnection.prototype._maybeSetIceAggressiveNomination', () => {
    const METHOD = PeerConnection.prototype._maybeSetIceAggressiveNomination;
    const navigator = typeof window === 'undefined'
      ? root.window.navigator
      : window.navigator;
    const USER_AGENT = navigator.userAgent;
    const SDP = 'bar\na=ice-lite\nfoo';
    let context;

    beforeEach(() => {
      navigator.userAgent = 'CriOS';
      context = { options: {} };
      toTest = METHOD.bind(context);
    });

    afterEach(() => {
      navigator.userAgent = USER_AGENT;
    });

    it('Should call setIceAggressiveNomination if forceAggressiveIceNomination is true', () => {
      context.options.forceAggressiveIceNomination = true;
      const result = toTest(SDP);
      assert(result, 'bar\nfoo');
    });

    it('Should not call setIceAggressiveNomination if forceAggressiveIceNomination is false', () => {
      context.options.forceAggressiveIceNomination = false;
      const result = toTest(SDP);
      assert(result, SDP);
    });
  });

  context('PeerConnection.prototype._initializeMediaStream', () => {
    const METHOD = PeerConnection.prototype._initializeMediaStream;
    const ICE_SERVERS = {SERVER_ONE: 1, SERVER_TWO: 2};
    const STATUS_OPEN = 'open';
    const STATUS_NOT_OPEN = 'not open';
    const PSTREAM_STATUS_DISCONNECTED = 'disconnected';
    const PSTREAM_STATUS_NOT_DISCONNECTED = 'not disconnected';
    const CONNECTION_ERROR = {info: { code: 31000, message: 'Cannot establish connection. Client is disconnected'}};

    let context = null;
    let pstream = null;
    let toTest = null;

    beforeEach(() => {
      pstream = {
        status: PSTREAM_STATUS_NOT_DISCONNECTED
      };
      context = {
        status: STATUS_NOT_OPEN,
        pstream,
        onerror: sinon.stub(),
        close: sinon.stub(),
        _setupPeerConnection: sinon.stub(),
        _setupChannel: sinon.stub()
      };
      toTest = METHOD.bind(context, ICE_SERVERS);
    });

    it('Should return false when status is open', () => {
      context.status = STATUS_OPEN;
      assert.strictEqual(toTest(), false);
      assert.equal(context.onerror.called, false);
      assert.equal(context._setupPeerConnection.called, false);
      assert.equal(context._setupChannel.called, false);
      assert.equal(context.close.called, false);
    });

    it('Should call onerror with error object and return false when pstream status is disconnected', () => {
      pstream.status = PSTREAM_STATUS_DISCONNECTED;
      assert.strictEqual(toTest(), false);
      assert(context.close.calledWithExactly());
      assert(context.onerror.calledBefore(context.close));
      sinon.assert.calledWithMatch(context.onerror, CONNECTION_ERROR);

      const rVal = context.onerror.firstCall.args[0];
      assert.equal(rVal.info.twilioError.code, 53001);

      assert.equal(context._setupPeerConnection.called, false);
      assert.equal(context._setupChannel.called, false);
    });

    it('Should call setup peer connection and return true when status is not open and pstream status is not disconnected', () => {
      assert.strictEqual(toTest(), true);
      assert(context._setupPeerConnection.calledWithExactly(ICE_SERVERS));
      assert(context._setupChannel.calledWithExactly());
      assert(context._setupPeerConnection.calledBefore(context._setupChannel));
      assert.equal(context.onerror.called, false);
      assert.equal(context.close.called, false);
    });
  });

  context('PeerConnection.prototype._setSinkIds', () => {
    const METHOD = PeerConnection.prototype._setSinkIds;

    let toTest = null;
    let context = null;

    beforeEach(() => {
      context = {
        _isSinkSupported: true,
        _updateAudioOutputs: sinon.stub().returns('_updateAudioOutputs'),
        sinkIds: 'before'
      };
      toTest = METHOD.bind(context);
    });

    it('Should return undefined when isSinkSupported is falsy', done => {
      context._isSinkSupported = '';
      toTest({}).then(() => {
        done('Should not resolve')
      }).catch(error => {
        assert.equal(error instanceof Error, true);
        assert.equal(error.message, 'Audio output selection is not supported by this browser');
        assert.equal(context.sinkIds, 'before');
      }).then(done).catch(done);
    });

    it('Should set this.sinkIds a set if sinkIds is an array', () => {
      const sinkIds = ['a', 'b', 'c'];
      context.version = { };
      assert.equal(toTest(sinkIds), '_updateAudioOutputs');
      assert(context.sinkIds instanceof Set);
      assert(context.sinkIds.has('a'));
      assert(context.sinkIds.has('b'));
      assert(context.sinkIds.has('c'));
    });

    it('Should set this.sinkIds a set if sinkIds is not iterable', () => {
      const sinkIds = 'a';
      context.version = { };
      assert.equal(toTest(sinkIds), '_updateAudioOutputs');
      assert(context.sinkIds instanceof Set);
      assert(context.sinkIds.has('a'));
    });

    it('Should set this.sinkIds but not call _updateAudioOutputs if version is empty', () => {
      const sinkIds = 'a';
      context._updateAudioOutputs = sinon.spy(() => Promise.resolve());
      return PeerConnection.prototype._setSinkIds.call(context, 'a').then(a => {
        assert(!a);
        assert(context.sinkIds instanceof Set);
        assert(context.sinkIds.has('a'));
        assert(!context._updateAudioOutputs.called);
      });
    });
  });

  context('PeerConnection.prototype._setupRTCIceTransportListener', () => {
    const METHOD = PeerConnection.prototype._setupRTCIceTransportListener;

    let context;
    let toTest;
    let iceTransport;

    beforeEach(() => {
      iceTransport = { getSelectedCandidatePair: () => 'foo' };
      context = {
        onselectedcandidatepairchange: sinon.stub(),
        _getRTCIceTransport: () => iceTransport,
      };
      toTest = METHOD.bind(context);
    });

    it('should not crash if iceTransport is not available', () => {
      context._getRTCIceTransport = () => null;
      assert(!toTest());
    });

    it('should only set onselectedcandidatepairchange listener once', () => {
      iceTransport.onselectedcandidatepairchange = 'bar';
      toTest();
      assert.equal(iceTransport.onselectedcandidatepairchange, 'bar');
    });

    it('should call onselectedcandidatepairchange callback', () => {
      toTest();
      assert(!!iceTransport.onselectedcandidatepairchange);

      iceTransport.onselectedcandidatepairchange();
      sinon.assert.calledWithExactly(context.onselectedcandidatepairchange, 'foo');
    });
  });

  context('PeerConnection.prototype._setupRTCDtlsTransportListener', () => {
    const METHOD = PeerConnection.prototype._setupRTCDtlsTransportListener;

    describe('when dtls transport is not supported', () => {
      let context = null;
      let transport = null;

      beforeEach(() => {
        transport = { state: 'new' };
        context = {
          getRTCDtlsTransport: sinon.stub().returns(transport),
          _log: log,
          _reportDtlsTransportState: PeerConnection.prototype._reportDtlsTransportState,
          ondtlstransportstatechange: sinon.stub(),
        };
        toTest = METHOD.bind(context);
      });

      it('should not subscribe to dtls state change if dtls transport is not yet available', () => {
        context.getRTCDtlsTransport = () => null;
        toTest();
        sinon.assert.notCalled(context.ondtlstransportstatechange);
      });

      it('should not subscribe to dtls state change more than once', () => {
        toTest();
        toTest();
        toTest();
        sinon.assert.calledOnce(context.ondtlstransportstatechange);
        assert(typeof transport.onstatechange === 'function');
      });
    });

    describe('on state changes', () => {
      let context = null;
      let transport = null;

      before(() => {
        transport = { state: 'new' };
        context = {
          getRTCDtlsTransport: sinon.stub().returns(transport),
          _log: log,
          _reportDtlsTransportState: PeerConnection.prototype._reportDtlsTransportState,
          ondtlstransportstatechange: sinon.stub(),
        };
        METHOD.call(context);

        sinon.assert.calledWithExactly(context.ondtlstransportstatechange, 'new');
        sinon.assert.calledOnce(context.ondtlstransportstatechange);
      });

      ['connecting', 'connected', 'closed', 'failed'].forEach(state => {
        it(`should call ondtlstransportstatechange when dtls transport state is ${state}`, () => {
          context.ondtlstransportstatechange = sinon.stub();
          transport.state = state;
          transport.onstatechange();

          sinon.assert.calledWithExactly(context.ondtlstransportstatechange, state);
          sinon.assert.calledOnce(context.ondtlstransportstatechange);
        });
      });
    });

    it('should not call ondtlstransportstatechange again for an already reported state', () => {
      const transport = { state: 'connected' };
      const context = {
        getRTCDtlsTransport: sinon.stub().returns(transport),
        _log: log,
        _reportDtlsTransportState: PeerConnection.prototype._reportDtlsTransportState,
        ondtlstransportstatechange: sinon.stub(),
      };
      METHOD.call(context);
      transport.onstatechange();
      sinon.assert.calledOnce(context.ondtlstransportstatechange);
      sinon.assert.calledWithExactly(context.ondtlstransportstatechange, 'connected');
    });
  });

  context('PeerConnection.prototype._setupChannel', () => {
    const METHOD = PeerConnection.prototype._setupChannel;

    let toTest = null;
    let context = null;
    let version = null;

    beforeEach(() => {
      version = {
        pc: {
          onicecandidate: sinon.stub(),
          onicegatheringstatechange: sinon.stub(),
          onopen: sinon.stub(),
          onsignalingstatechange: sinon.stub(),
        }
      };
      context = {
        version,
        options: {},
        _log: log,
        onfailed: sinon.stub(),
        onopen: sinon.stub(),
        onicecandidate: sinon.stub(),
        onicegatheringstatechange: sinon.stub(),
        oniceconnectionstatechange: sinon.stub(),
        onpcconnectionstatechange: sinon.stub(),
        _hasIceCandidates: false,
        _onMediaConnectionStateChange: sinon.stub(),
        _onIceGatheringFailure: sinon.stub(),
        _setupRTCIceTransportListener: sinon.stub(),
        _startIceGatheringTimeout: sinon.stub(),
        _stopIceGatheringTimeout: sinon.stub(),
      };
      toTest = METHOD.bind(context);
    });

    describe('pc.onicecandidate', () => {
      it('Should call onicecandidate callback', () => {
        toTest();
        version.pc.onicecandidate({ candidate: 'foo' });
        sinon.assert.calledWith(context.onicecandidate, 'foo');
      });

      it('Should not set hasIceCandidates flag if candidate is null', () => {
        toTest();
        version.pc.onicecandidate({ candidate: null });
        assert(!context._hasIceCandidates);
      });

      it('Should set hasIceCandidates flag if candidate is not null', () => {
        toTest();
        version.pc.onicecandidate({ candidate: 'foo' });
        assert(context._hasIceCandidates);
      });

      it('Should not set ICE transport listener if candidate is null', () => {
        toTest();
        version.pc.onicecandidate({ candidate: null });
        sinon.assert.notCalled(context._setupRTCIceTransportListener);
      });

      it('Should set ICE transport listener if candidate is not null', () => {
        toTest();
        version.pc.onicecandidate({ candidate: 'foo' });
        sinon.assert.calledOnce(context._setupRTCIceTransportListener);
      });
    });

    describe('pc.onicegatheringstatechange', () => {
      it('Should call onicegatheringstatechange callback', () => {
        toTest();
        version.pc.iceGatheringState = 'gathering';
        version.pc.onicegatheringstatechange();
        sinon.assert.calledWith(context.onicegatheringstatechange, 'gathering');
      });

      it('Should start ICE Gathering timeout', () => {
        toTest();
        version.pc.iceGatheringState = 'gathering';
        version.pc.onicegatheringstatechange();
        sinon.assert.calledOnce(context._startIceGatheringTimeout);
      });

      it('Should stop ICE Gathering timeout on complete', () => {
        toTest();
        version.pc.iceGatheringState = 'complete';
        version.pc.onicegatheringstatechange();
        sinon.assert.calledOnce(context._stopIceGatheringTimeout);
      });

      it('Should not raise ICE Gathering failure if ICE Candidates are found', () => {
        toTest();
        version.pc.iceGatheringState = 'gathering';
        version.pc.onicegatheringstatechange();
        version.pc.onicecandidate({ candidate: 'foo' });
        version.pc.iceGatheringState = 'complete';
        version.pc.onicegatheringstatechange();
        sinon.assert.notCalled(context._onIceGatheringFailure);
        sinon.assert.callOrder(context._startIceGatheringTimeout, context._stopIceGatheringTimeout);
      });

      it('Should raise ICE Gathering failure if ICE Candidates are not found', () => {
        toTest();
        version.pc.iceGatheringState = 'gathering';
        version.pc.onicegatheringstatechange();
        version.pc.iceGatheringState = 'complete';
        version.pc.onicegatheringstatechange();
        sinon.assert.calledWith(context._onIceGatheringFailure, 'none');
      });

      it('Should not raise ICE Gathering failure if ICE Candidates are found '
        + 'and icegatheringstate transitions to "gathering" last', () => {
          toTest();
          version.pc.onicecandidate({ candidate: 'foo' });
          version.pc.iceGatheringState = 'gathering';
          version.pc.onicegatheringstatechange();
          version.pc.iceGatheringState = 'complete';
          version.pc.onicegatheringstatechange();
          sinon.assert.notCalled(context._onIceGatheringFailure);
      });

      it('Should start ICE Gathering timeout if ICE Gathering failed mid process', () => {
        toTest();
        context._hasIceCandidates = true;
        context._hasIceGatheringFailures = true;
        version.pc.iceGatheringState = 'complete';
        version.pc.onicegatheringstatechange();
        sinon.assert.calledOnce(context._startIceGatheringTimeout);
      });
    });

    ['new', 'checking', 'connected', 'completed', 'failed', 'disconnected', 'closed'].forEach((currentState) => {
      it(`Should call _onMediaConnectionStateChange when pc.iceConnectionState transitions to "${currentState}" state`, () => {
        version.pc.iceConnectionState = currentState;
        toTest();
        version.pc.oniceconnectionstatechange();
        sinon.assert.callCount(context._onMediaConnectionStateChange, 1);
        sinon.assert.calledWith(context._onMediaConnectionStateChange, currentState);
      });

      it(`Should call _onMediaConnectionStateChange when pc.connectionState transitions to "${currentState}" state`, () => {
        version.pc.connectionState = currentState;
        toTest();
        version.pc.onconnectionstatechange();
        sinon.assert.callCount(context._onMediaConnectionStateChange, 1);
        sinon.assert.calledWith(context._onMediaConnectionStateChange, currentState);
      });

      it(`Should call mediaStream.oniceconnectionstatechange when pc.iceConnectionState transitions to "${currentState}" state`, () => {
        version.pc.iceConnectionState = currentState;
        toTest();
        version.pc.oniceconnectionstatechange();
        sinon.assert.callCount(context.oniceconnectionstatechange, 1);
        sinon.assert.calledWith(context.oniceconnectionstatechange, currentState);
      });

      it(`Should call mediaStream.onpcconnectionstatechange when pc.connectionState transitions to "${currentState}" state`, () => {
        version.pc.connectionState = currentState;
        toTest();
        version.pc.onconnectionstatechange();
        sinon.assert.callCount(context.onpcconnectionstatechange, 1);
        sinon.assert.calledWith(context.onpcconnectionstatechange, currentState);
      });
    });
  });

  context('PeerConnection.prototype._startIceGatheringTimeout', () => {
    const METHOD = PeerConnection.prototype._startIceGatheringTimeout;

    let toTest = null;
    let clock = null;
    let context = null;

    beforeEach(() => {
      clock = sinon.useFakeTimers(Date.now());
      context = {
        _stopIceGatheringTimeout: sinon.stub(),
        _onIceGatheringFailure: sinon.stub(),
      };
      toTest = METHOD.bind(context);
    });

    afterEach(() => {
      clock.restore();
    });

    it('Should stop existing timeout', () => {
      toTest();
      sinon.assert.called(context._stopIceGatheringTimeout);
    });

    it('Should raise ICE Gathering timeout', () => {
      toTest();
      clock.tick(15001);
      sinon.assert.calledWithExactly(context._onIceGatheringFailure, 'timeout');
    });

    it('Should not raise ICE Gathering timeout in less than 15s', () => {
      toTest();
      clock.tick(14999);
      sinon.assert.notCalled(context._onIceGatheringFailure);
    });
  });

  context('PeerConnection.prototype._onIceGatheringFailure', () => {
    const METHOD = PeerConnection.prototype._onIceGatheringFailure;

    let toTest = null;
    let context = null;

    beforeEach(() => {
      context = {
        _hasIceGatheringFailures: false,
        onicegatheringfailure: sinon.stub(),
      };
      toTest = METHOD.bind(context);
    });
    it('Should set _hasIceGatheringFailures to true', () => {
      toTest();
      assert(context._hasIceGatheringFailures);
    });

    it('Should call onicegatheringfailure callback', () => {
      toTest();
      sinon.assert.calledOnce(context.onicegatheringfailure);
    });
  });

  context('PeerConnection.prototype._onMediaConnectionStateChange', () => {
    const METHOD = PeerConnection.prototype._onMediaConnectionStateChange;

    let toTest = null;
    let context = null;

    beforeEach(() => {
      context = {
        _iceState: 'new',
        _stopIceGatheringTimeout: sinon.stub(),
        _stopIceRestartTimeout: sinon.stub(),
        _log: log,
        onconnected: sinon.stub(),
        onreconnected: sinon.stub(),
        ondisconnected: sinon.stub(),
        onfailed: sinon.stub(),
      };
      toTest = METHOD.bind(context);
    });

    it('Should save current state internally', () => {
      context._iceState = 'connected';
      toTest('disconnected');
      assert.equal(context._iceState, 'disconnected');
    });

    it('Should call onconnected', () => {
      context._iceState = 'new';
      context._hasIceGatheringFailures = true;
      context._isIceRestarting = false;
      context._isIceRestartPending = true;
      toTest('connected');
      assert(!context._hasIceGatheringFailures);
      assert(!context._isIceRestartPending);
      sinon.assert.calledWith(context.onconnected, 'Media connection established.');
      sinon.assert.calledOnce(context._stopIceGatheringTimeout);
      sinon.assert.calledOnce(context._stopIceRestartTimeout);
    });

    it('Should leave a restart waiting for its answer running when connected', () => {
      context._iceState = 'disconnected';
      context._isIceRestarting = true;
      context._isIceRestartPending = true;
      toTest('connected');
      assert(context._isIceRestarting);
      assert(context._isIceRestartPending);
      sinon.assert.calledOnce(context.onreconnected);
      sinon.assert.notCalled(context._stopIceRestartTimeout);
    });

    it('Should call ondisconnected', () => {
      context._iceState = 'connected';
      toTest('disconnected');
      sinon.assert.calledWith(context.ondisconnected, 'ICE liveliness check failed. May be having trouble connecting to Twilio');
    });

    it('Should call onfailed', () => {
      context._iceState = 'connected';
      toTest('failed');
      sinon.assert.calledWith(context.onfailed, 'Connection with Twilio was interrupted.');

      context._iceState = 'disconnected';
      toTest('failed');
      sinon.assert.calledWith(context.onfailed, 'Connection with Twilio was interrupted.');
    });

    it('Should call onreconnected', () => {
      context._iceState = 'disconnected';
      toTest('connected');
      sinon.assert.calledWith(context.onreconnected, 'ICE liveliness check succeeded. Connection with Twilio restored');

      context._iceState = 'failed';
      toTest('connected');
      sinon.assert.calledWith(context.onreconnected, 'ICE liveliness check succeeded. Connection with Twilio restored');
    });
  });

  context('PeerConnection.prototype._updateAudioOutputs', () => {
    const METHOD = PeerConnection.prototype._updateAudioOutputs;
    const SINK_IDS = ['a', 'b', 'c', 'd', 'e', 'f'];
    const HAS_IDS = ['a', 'b', 'c', 'g', 'h'];
    const ERROR = new Error('error message');

    let toTest = null;
    let context = null;

    beforeEach(() => {
      context = {
        status: 'open',
        pcStream: {},
        sinkIds: new Set(SINK_IDS),
        outputs: new Set(HAS_IDS),
        _audioOutputUpdate: Promise.resolve(),
        _createAudioOutput: sinon.stub().returns(Promise.resolve()),
        _removeAudioOutput: sinon.stub().returns(Promise.resolve())
      };
      toTest = METHOD.bind(context);
    });

    it('Should call createAudioOutput for all sinkIds when there is no outputs', done => {
      context.outputs = new Set();
      toTest().then(() => {
        assert(context._createAudioOutput.alwaysCalledOn(context));
        assert.equal(context._removeAudioOutput.called, false);
      }).then(done).catch(done);
    });

    it('Should call removeAudioOutput for all outputs when there is no sinkIds', done => {
      context.sinkIds = new Set();
      toTest().then(() => {
        assert(context._removeAudioOutput.alwaysCalledOn(context));
        assert.equal(context._createAudioOutput.called, false);
      }).then(done).catch(done);
    });

    it('Should call createAudioOutput for all new sinkIds and call removeAudioOutput for all outputs which are not in sinkIds collection', done => {
      toTest().then(() => {
        assert(context._removeAudioOutput.alwaysCalledOn(context));
        assert(context._createAudioOutput.alwaysCalledOn(context));
        assert(context._removeAudioOutput.calledWith('g'));
        assert(context._removeAudioOutput.calledWith('h'));
        assert(context._createAudioOutput.calledWith('d'));
        assert(context._createAudioOutput.calledWith('e'));
        assert(context._createAudioOutput.calledWith('f'));
        assert.equal(context._removeAudioOutput.callCount, 2);
        assert.equal(context._createAudioOutput.callCount, 3);
      }).then(done).catch(done);
    });

    it('Should reject and should not call removeAudioOutput when createAudioOutput rejects', done => {
      context._createAudioOutput.returns(Promise.reject(ERROR));
      toTest().catch(aError => {
        assert.equal(aError.message, ERROR.message);
        assert(context._createAudioOutput.alwaysCalledOn(context));
        assert.equal(context._removeAudioOutput.called, false);
      }).then(done).catch(done);
    });

    it('Should reject and should have called createAudioOutput when removeAudioOutput rejects', done => {
      context._removeAudioOutput.returns(Promise.reject(ERROR));
      toTest().catch(aError => {
        assert.equal(aError.message, ERROR.message);
        assert(context._removeAudioOutput.alwaysCalledOn(context));
        assert(context._createAudioOutput.alwaysCalledOn(context));
        assert(context._createAudioOutput.calledWith('d'));
        assert(context._createAudioOutput.calledWith('e'));
        assert(context._createAudioOutput.calledWith('f'));
        assert.equal(context._createAudioOutput.callCount, 3);
      }).then(done).catch(done);
    });

    it('Should returns results from removeAudioOutput when everything resolves', done => {
      context._removeAudioOutput
        .withArgs('g').returns(Promise.resolve('g'))
        .withArgs('h').returns(Promise.resolve('h'));
      toTest().then(aResults => {
        assert.equal(context._removeAudioOutput.callCount, 2);
        assert.equal(aResults.length, 2);
        assert.notEqual(aResults.indexOf('h'), -1);
        assert.notEqual(aResults.indexOf('g'), -1);
      }).then(done).catch(done);
    });

    describe('when called again before a pass settles', () => {
      beforeEach(() => {
        context.sinkIds = new Set(['a']);
        context.outputs = new Map([['g', {}]]);
        context._createAudioOutput = sinon.spy(id => new Promise(resolve => setTimeout(resolve))
          .then(() => context.outputs.set(id, {})));
        context._removeAudioOutput = sinon.spy(id => {
          context.outputs.delete(id);
          return Promise.resolve();
        });
      });

      it('Should diff against the outputs the previous pass left', async () => {
        await Promise.all([toTest(), toTest()]);
        assert.equal(context._createAudioOutput.callCount, 1);
        assert.equal(context._removeAudioOutput.callCount, 1);
        assert.deepStrictEqual(Array.from(context.outputs.keys()), ['a']);
      });

      it('Should still run when the previous pass rejects', async () => {
        context._createAudioOutput = sinon.stub().onFirstCall().rejects(ERROR);
        context._createAudioOutput.callsFake(id => Promise.resolve(context.outputs.set(id, {})));
        await assert.rejects(toTest(), ERROR);
        await toTest();
        assert.equal(context._createAudioOutput.callCount, 2);
        assert.deepStrictEqual(Array.from(context.outputs.keys()), ['a']);
      });

      it('Should not start the next pass while a failed pass is still creating outputs', async () => {
        context.sinkIds = new Set(['a', 'b']);
        context._createAudioOutput = sinon.spy(id => id === 'a'
          ? Promise.reject(ERROR)
          : new Promise(resolve => setTimeout(resolve, 10)).then(() => context.outputs.set(id, {})));
        const first = toTest();
        await new Promise(resolve => setImmediate(resolve));
        context.sinkIds = new Set(['b']);
        const second = toTest();

        await assert.rejects(first, ERROR);
        await second;
        assert.equal(context._createAudioOutput.withArgs('b').callCount, 1);
        assert.deepStrictEqual(Array.from(context.outputs.keys()), ['b']);
      });

      it('Should not run before there is a remote stream to play', async () => {
        context.pcStream = null;
        await Promise.all([toTest(), toTest()]);
        assert.equal(context._createAudioOutput.callCount, 0);
        assert.equal(context._removeAudioOutput.callCount, 0);
      });

      it('Should not run when the PeerConnection closes first', async () => {
        const first = toTest();
        const second = toTest();
        context.status = 'closed';
        await Promise.all([first, second]);
        assert.equal(context._createAudioOutput.callCount, 0);
        assert.equal(context._removeAudioOutput.callCount, 0);
      });
    });

    it('Should move the master output to the last sink set when the second set lands mid-update', async () => {
      // Each create and setSinkId waits here until released, so the passes overlap by construction.
      const waiting = [];
      const wait = () => new Promise(resolve => waiting.push(resolve));
      const settle = () => new Promise(resolve => setImmediate(resolve));
      const createOutput = () => ({ audio: { pause: sinon.stub(), setSinkId: sinon.spy(wait) } });
      const master = createOutput();
      const pc = Object.assign(Object.create(PeerConnection.prototype), {
        _audioOutputUpdate: Promise.resolve(),
        _isSinkSupported: true,
        _log: log,
        _masterAudioDeviceId: 'default',
        outputs: new Map([['default', master]]),
        pcStream: {},
        sinkIds: new Set(['default']),
        status: 'open',
        version: {},
      });
      pc._createAudioOutput = id => wait().then(() => pc.outputs.set(id, createOutput()));

      const first = pc._setSinkIds(['A']);
      await settle();
      assert.equal(waiting.length, 1, 'Expected the first pass to be creating its output');
      const second = pc._setSinkIds(['B']);
      const done = Promise.all([first, second]);
      let finished = false;
      done.then(() => { finished = true; }, () => { finished = true; });
      for (let step = 0; step < 20 && !finished; step++) {
        waiting.splice(0).forEach(resolve => resolve());
        await settle();
      }
      assert(finished, 'Expected both passes to settle');

      await done;
      assert.equal(pc._masterAudioDeviceId, 'B');
      assert.deepStrictEqual(Array.from(pc.outputs.keys()), ['B']);
      assert.equal(pc.outputs.get('B'), master);
    });

    it('Should not move the master output to another output removed in the same pass', async () => {
      const createOutput = () => ({ audio: { pause: sinon.stub(), setSinkId: sinon.stub().resolves() } });
      const master = createOutput();
      const y = createOutput();
      const pc = Object.assign(Object.create(PeerConnection.prototype), {
        _audioOutputUpdate: Promise.resolve(),
        _isSinkSupported: true,
        _log: log,
        _masterAudioDeviceId: 'M',
        outputs: new Map([['M', master], ['X', createOutput()], ['Y', y]]),
        pcStream: {},
        sinkIds: new Set(['M', 'X', 'Y']),
        status: 'open',
        version: {},
      });

      await pc._setSinkIds(['Y']);

      assert.equal(pc._masterAudioDeviceId, 'Y');
      assert.deepStrictEqual(Array.from(pc.outputs.keys()), ['Y']);
      assert.equal(pc.outputs.get('Y'), master);
      assert(y.audio.pause.calledOnce);
    });
  });

  context('PeerConnection.prototype._createAudioOutput', () => {
    const METHOD = PeerConnection.prototype._createAudioOutput;
    const ID = 'this is ID';
    const DEST_STREAM = 'dest.stream';
    const SOURCE = 'this is source';
    const MESSAGE = 'this is error';
    const ERROR = new Error(MESSAGE);

    let toTest = null;
    let context = null;
    let audio = null;
    let dest = null;

    beforeEach(() => {
      dest = {
        stream: DEST_STREAM
      };
      audio = {
        setSinkId: sinon.stub().returns(Promise.resolve()),
        play: sinon.stub(),
        srcObject: null,
      };
      context = {
        outputs: {
          set: sinon.stub()
        },
        window: {
          URL: {
            createObjectURL: sinon.stub().returns(SOURCE)
          },
          webkitURL: {
            createObjectURL: sinon.stub().returns(SOURCE)
          }
        },
        _audioContext: {
          createMediaStreamDestination: sinon.stub().returns(dest),
        },
        _audioHelper: {
          _maybeCreateRemoteProcessedStream: sinon.stub().returns(Promise.resolve(DEST_STREAM))
        },
        _log: log,
        _mediaStreamSource: {
          connect: sinon.stub()
        },
        _createAudio: sinon.stub().returns(audio)
      };
      toTest = METHOD.bind(context, ID);
    });

    it('Should reject without playing when the stream cannot be attached', async () => {
      context._audioHelper._maybeCreateRemoteProcessedStream.returns(Promise.reject(ERROR));
      await assert.rejects(toTest(), ERROR);
      assert(log.error.calledOnce);
      assert.equal(audio.setSinkId.called, false);
      assert.equal(audio.play.called, false);
      assert.equal(context.outputs.set.called, false);
    });

    it('Should create media stream, connect to it and start playing audio and set outputs when no errors or rejections with window.URL', done => {
      context.window.webkitURL = null;
      toTest().then(() => {
        assert(context._audioContext.createMediaStreamDestination.calledOnce);
        assert(context._audioContext.createMediaStreamDestination.calledWithExactly());
        assert(context._mediaStreamSource.connect.calledOnce);
        assert(context._mediaStreamSource.connect.calledWithExactly(dest));
        assert(context._createAudio.calledOnce);
        assert(audio.setSinkId.calledOnce);
        assert(audio.setSinkId.calledWithExactly(ID));
        assert(audio.setSinkId.calledBefore(audio.play));
        assert(audio.play.calledOnce);
        assert(audio.play.calledWithExactly());
        assert(context.outputs.set.calledOnce);
        assert(context.outputs.set.calledWithExactly(ID, {
          audio,
          dest
        }));
      }).then(done).catch(done)
    });

    it('Should create media stream, connect to it and start playing audio and set outputs when no errors or rejections with window.webkitURL', done => {
      context.window.URL = null;
      toTest().then(() => {
        assert(context._audioContext.createMediaStreamDestination.calledOnce);
        assert(context._audioContext.createMediaStreamDestination.calledWithExactly());
        assert(context._mediaStreamSource.connect.calledOnce);
        assert(context._mediaStreamSource.connect.calledWithExactly(dest));
        assert(context._createAudio.calledOnce);
        assert(audio.setSinkId.calledOnce);
        assert(audio.setSinkId.calledWithExactly(ID));
        assert(audio.setSinkId.calledBefore(audio.play));
        assert(audio.play.calledOnce);
        assert(audio.play.calledWithExactly());
        assert(context.outputs.set.calledOnce);
        assert(context.outputs.set.calledWithExactly(ID, {
          audio,
          dest
        }));
      }).then(done).catch(done)
    });

    it('Should throw error when createMediaStreamDestination throws error', () => {
      context._audioContext.createMediaStreamDestination.throws(ERROR);
      assert.throws(toTest, Error, MESSAGE);
    });

    it('Should throw error when mediaStreamSource connect throws error', () => {
      context._mediaStreamSource.connect.throws(ERROR);
      assert.throws(toTest, Error, MESSAGE);
    });

    it('Should reject and not call audio play and set outputs when setSinkIds rejects', done => {
      audio.setSinkId.returns(Promise.reject(ERROR));
      toTest().catch(aError => {
        assert.equal(aError.message, ERROR.message);
        assert.equal(audio.play.called, false);
        assert.equal(context.outputs.set.called, false);
      }).then(done).catch(done);
    });

    it('Should reject and set outputs when audio play rejects', done => {
      audio.play.returns(Promise.reject(ERROR));
      toTest().catch(aError => {
        assert.equal(aError.message, ERROR.message);
        assert.equal(context.outputs.set.called, false);
        assert(audio.setSinkId.calledOnce);
      }).then(done).catch(done);
    });

    it('Should reject when outputs set throws error', done => {
      context.outputs.set.throws(ERROR);
      toTest().catch(aError => {
        assert.equal(aError.message, ERROR.message);
        assert(audio.setSinkId.calledOnce);
        assert(audio.play.calledOnce);
      }).then(done).catch(done);
    });
  });

  context('PeerConnection.prototype._onAddTrack', () => {
    it('Should log a warning when updating the audio outputs fails', async () => {
      const error = new Error('update failed');
      const pc = Object.assign(Object.create(PeerConnection.prototype), {
        _audioContext: { createMediaStreamSource: sinon.stub().returns({}) },
        _audioHelper: { _maybeCreateRemoteProcessedStream: stream => Promise.resolve(stream) },
        _createAudio: () => ({ play: sinon.stub().resolves() }),
        _log: log,
        _updateAudioOutputs: sinon.stub().rejects(error),
        outputs: new Map(),
      });

      pc._onAddTrack(pc, {});
      await new Promise(resolve => setImmediate(resolve));
      assert(log.warn.calledOnce);
      assert.equal(log.warn.args[0][1], error);
    });
  });

  context('PeerConnection.prototype._removeAudioOutputs', () => {
    const METHOD = PeerConnection.prototype._removeAudioOutputs;
    const OUTPUTS = [['a', 'a1'], ['b', 'b1'], ['c', 'c1']];
    const SRC_OBJECT = { tempKey: 'tempVal' };
    const SRC_URL = 'http://google.com';

    let toTest = null;
    let context = null;

    beforeEach(() => {
      context = {
        outputs: new Map(OUTPUTS),
        _removeAudioOutput: sinon.stub(),
        _masterAudio: { paused: true },
        _masterAudioDeviceId: 1,
        _disableOutput: sinon.stub()
      };
      toTest = METHOD.bind(context);
    });

    it('Should call remove audio output on every key in output and return results from remove audio output', () => {
      context._removeAudioOutput
        .withArgs('a').returns('a1')
        .withArgs('b').returns('b1')
        .withArgs('c').returns('c1');
      const actual = toTest();
      assert.notEqual(actual.indexOf('a1'), -1);
      assert.notEqual(actual.indexOf('b1'), -1);
      assert.notEqual(actual.indexOf('c1'), -1);
      assert.equal(actual.length, 3);
      assert(context._removeAudioOutput.calledThrice);
      assert(context._removeAudioOutput.calledWith('a'));
      assert(context._removeAudioOutput.calledWith('b'));
      assert(context._removeAudioOutput.calledWith('c'));
      assert(context._removeAudioOutput.calledOn(context));
    });

    it('Should properly release audio srcObject when removing outputs', () => {
      context._masterAudio.srcObject = SRC_OBJECT;
      const ref = context._masterAudio;
      toTest();
      assert.equal(ref.srcObject, null);
      assert.equal(context._masterAudio, null);
    });

    it('Should properly release audio src when removing outputs', () => {
      context._masterAudio.src = SRC_URL;
      const ref = context._masterAudio;
      toTest();
      assert.equal(ref.src, '');
      assert.equal(context._masterAudio, null);
    });
  });

  context('PeerConnection.prototype._removeAudioOutput', () => {
    const METHOD = PeerConnection.prototype._removeAudioOutput;
    const ID = '123';
    const ID_NUMB = 123;
    const ID_DIFF = 'diff from 123';
    const MESSAGE = 'this ir error message';
    const ERROR = new Error(MESSAGE);

    let toTest = null;
    let context = null;

    beforeEach(() => {
      context = {
        _masterAudioDeviceId: ID,
        _reassignMasterOutput: sinon.stub().returns('_reassignMasterOutput'),
        _disableOutput: sinon.stub(),
        outputs: {
          delete: sinon.stub()
        }
      };
      toTest = METHOD.bind(context, ID);
    });

    it('Should reasign master output when master audio device id is argument id', () => {
      assert.equal(toTest(), '_reassignMasterOutput');
      assert(context._reassignMasterOutput.calledOnce);
      assert(context._reassignMasterOutput.calledWithExactly(context, ID));
      assert.equal(context._disableOutput.called, false);
      assert.equal(context.outputs.delete.called, false);
    });

    it('Should disable output and delete it from outputs collection and return resolved promise when ids are not equa', done => {
      context._masterAudioDeviceId = ID_DIFF;
      toTest().then(result => {
        assert.strictEqual(result, undefined);
        assert.equal(context._reassignMasterOutput.called, false);
        assert(context._disableOutput.calledOnce);
        assert(context._disableOutput.calledWithExactly(context, ID));
        assert(context.outputs.delete.calledOnce);
        assert(context.outputs.delete.calledWithExactly(ID));
      }).then(done).catch(done);
    });

    it('Should disable and delete device when ids are not strictly equal', done => {
      context._masterAudioDeviceId = ID_NUMB;
      toTest().then(result => {
        assert.strictEqual(result, undefined);
        assert.equal(context._reassignMasterOutput.called, false);
        assert(context._disableOutput.calledOnce);
        assert(context._disableOutput.calledWithExactly(context, ID));
        assert(context.outputs.delete.calledOnce);
        assert(context.outputs.delete.calledWithExactly(ID));
      }).then(done).catch(done);
    });

    it('Should throw error when reassignMasterOutput throws error', () => {
      context._reassignMasterOutput.throws(ERROR);
      assert.throws(toTest, Error, MESSAGE);
      assert.equal(context._disableOutput.called, false);
    });

    it('Should throw error when disable output throws error', () => {
      context._masterAudioDeviceId = ID_DIFF;
      context._disableOutput.throws(ERROR);
      assert.throws(toTest, Error, MESSAGE);
      assert.equal(context.outputs.delete.called, false);
    });

    it('Should throw error when collection throws error', () => {
      context._masterAudioDeviceId = ID_DIFF;
      context.outputs.delete.throws(ERROR);
      assert.throws(toTest, Error, MESSAGE);
      assert(context._disableOutput.calledOnce);
    });
  });

  context('PeerConnection.prototype._disableOutput', () => {
    const METHOD = PeerConnection.prototype._disableOutput;

    let toTest = null;
    let pc = null;
    let output = null;

    beforeEach(() => {
      output = {
        audio: {
          pause: sinon.stub(),
          src: 'before'
        },
        dest: {
          disconnect: sinon.stub()
        }
      };
      pc = {
        outputs: {
          get: sinon.stub().returns(output)
        }
      };
      toTest = METHOD.bind(null, pc, 'id');
    });

    it('Should get output by id pause and disconnect it when all methods are defined', () => {
      assert.strictEqual(toTest(), undefined);
      assert(output.audio.pause.calledOnce);
      assert(output.audio.pause.calledWithExactly());
      assert(output.dest.disconnect.calledOnce);
      assert(output.dest.disconnect.calledWithExactly());
      assert.equal(output.audio.src, '');
    });

    it('Should return early when output not present in collections', () => {
      pc.outputs.get.returns(null);
      assert.strictEqual(toTest(), undefined);
    });

    it('Should not call pause on audio if audio does not exist in output', () => {
      output.audio = null;
      assert.strictEqual(toTest(), undefined);
      assert(output.dest.disconnect.calledOnce);
      assert(output.dest.disconnect.calledWithExactly());
    });

    it('Should not call disconnect on dest if dest does not exist in output', () => {
      output.dest = null;
      assert.strictEqual(toTest(), undefined);
      assert(output.audio.pause.calledOnce);
      assert(output.audio.pause.calledWithExactly());
    });
  });

  context('PeerConnection.prototype._reassignMasterOutput', () => {
    const METHOD = PeerConnection.prototype._reassignMasterOutput;
    const OUTPUTS = [['a', 'a1'], ['b', 'b1'], ['c', 'c1']];
    const MASTER_ID = 'masterId';
    const MESSAGE = 'error message';
    const ERROR = new Error(MESSAGE);
    let toTest = null;
    let pc = null;
    let output = null;
    let context = null;

    beforeEach(() => {
      output = {
        audio: {
          pause: sinon.stub(),
          src: 'before',
          setSinkId: sinon.stub()
        },
        dest: {
          disconnect: sinon.stub()
        }
      };
      pc = {
        _masterAudioDeviceId: 'before',
        outputs: new Map(OUTPUTS),
        sinkIds: new Set(['a', 'b', 'c'])
      };
      pc.outputs.set(MASTER_ID, output);
      context = {
        _disableOutput: sinon.stub(),
        _log: log,
      };
      toTest = METHOD.bind(context, pc, MASTER_ID);
    });

    it('Should call setSinkId with default when audio outputs are empty', done => {
      output.audio.setSinkId.returns(Promise.resolve());
      pc.outputs.delete('a');
      pc.outputs.delete('b');
      pc.outputs.delete('c');
      toTest().then(() => {
        assert.equal(pc.outputs.has(MASTER_ID), false);
        assert(output.audio.setSinkId.calledWithExactly('default'));
        assert(context._disableOutput.calledWithExactly(pc, 'default'));
        assert.deepStrictEqual(pc.outputs.get('default'), output);
        assert.deepStrictEqual(pc._masterAudioDeviceId, 'default');
        assert(output.audio.setSinkId.calledBefore(context._disableOutput));
      }).then(done).catch(done);
    });

    it('Should call setSinkId with first available audio device from outputs', done => {
      output.audio.setSinkId.returns(Promise.resolve());
      toTest().then(() => {
        assert(pc.outputs.has('a'));
        assert(pc.outputs.has('c'));
        assert(pc.outputs.has('b'));
        assert.equal(pc.outputs.has(MASTER_ID), false);
        assert(output.audio.setSinkId.calledWithExactly('a'));
        assert(context._disableOutput.calledWithExactly(pc, 'a'));
        assert.deepStrictEqual(pc.outputs.get('a'), output);
        assert.deepStrictEqual(pc._masterAudioDeviceId, 'a');
        assert(output.audio.setSinkId.calledBefore(context._disableOutput));
      }).then(done).catch(done);
    });

    it('Should skip outputs that are no longer selected', () => {
      output.audio.setSinkId.returns(Promise.resolve());
      pc.sinkIds = new Set(['c']);
      return toTest().then(() => {
        assert(output.audio.setSinkId.calledWithExactly('c'));
        assert(context._disableOutput.calledWithExactly(pc, 'c'));
        assert.deepStrictEqual(pc.outputs.get('c'), output);
        assert.deepStrictEqual(pc._masterAudioDeviceId, 'c');
      });
    });

    it('Should use the first output if none is still selected', () => {
      output.audio.setSinkId.returns(Promise.resolve());
      pc.sinkIds = new Set(['z']);
      return toTest().then(() => {
        assert(output.audio.setSinkId.calledWithExactly('a'));
        assert.deepStrictEqual(pc._masterAudioDeviceId, 'a');
      });
    });

    it('Should call setSinkId with \'\' if empty string is first device', done => {
      output.audio.setSinkId.returns(Promise.resolve());
      pc.outputs.delete('a');
      pc.outputs.delete('b');
      pc.outputs.delete('c');
      pc.outputs.set('', '1');
      toTest().then(() => {
        assert(pc.outputs.has(''));
        assert.equal(pc.outputs.has(MASTER_ID), false);
        assert(output.audio.setSinkId.calledWithExactly(''));
        assert(context._disableOutput.calledWithExactly(pc, ''));
        assert.deepStrictEqual(pc.outputs.get(''), output);
        assert.deepStrictEqual(pc._masterAudioDeviceId, '');
        assert(output.audio.setSinkId.calledBefore(context._disableOutput));
      }).then(done).catch(done);
    });

    it('Should add back pc output when setSinkId rejects', () => {
      output.audio.setSinkId.returns(Promise.reject(ERROR));
      return toTest().then(() => {
        assert(pc.outputs.has('a'));
        assert(pc.outputs.has('c'));
        assert(pc.outputs.has('b'));
        assert(pc.outputs.has(MASTER_ID));
        assert(output.audio.setSinkId.calledWithExactly('a'));
        assert.equal(context._disableOutput.called, false);
        assert.deepStrictEqual(pc.outputs.get('a'), 'a1');
        assert.deepStrictEqual(pc._masterAudioDeviceId, 'before');
      });
    });
  });

  context('PeerConnection.prototype._getRTCIceTransport', () => {
    const METHOD = PeerConnection.prototype._getRTCIceTransport;

    let toTest = null;
    let context = null;

    beforeEach(() => {
      context = {};
      toTest = METHOD.bind(context);
    });

    it('should return null if dtls transport is not available', () => {
      context.getRTCDtlsTransport = () => null;
      assert(!toTest());
    });

    it('should return null if dtls transport is available and ice transport is not available', () => {
      context.getRTCDtlsTransport = () => ({});
      assert(!toTest());
    });

    it('should return iceTransport if it is available', () => {
      context.getRTCDtlsTransport = () => ({ iceTransport: 'foo' });
      assert.equal(toTest(), 'foo');
    });
  });

  context('PeerConnection.prototype.getRTCDtlsTransport', () => {
    const METHOD = PeerConnection.prototype.getRTCDtlsTransport;

    let toTest = null;
    let context = null;
    let pc = null;

    beforeEach(() => {
      pc = {};
      context = {
        version: {
          pc
        }
      };
      toTest = METHOD.bind(context);
    });

    it('Should return null if pc is null', () => {
      const transport = METHOD.call({ version: {} });
      assert.equal(transport, null);
    });

    it('Should return null if version is null', () => {
      const transport = METHOD.call({});
      assert.equal(transport, null);
    });

    it('Should return null if getSenders is not supported', () => {
      const transport = toTest();
      assert.equal(transport, null);
    });

    it('Should return null if getSenders is supported but there is no RTPSender available', () => {
      pc.getSenders = () => [];
      const transport = toTest();
      assert.equal(transport, null);
    });

    it('Should return null if there is RTPSender available but RTCDtlsTransport is not supported', () => {
      pc.getSenders = () => [{}];
      const transport = toTest();
      assert.equal(transport, null);
    });

    it('Should return RTCDtlsTransport if it is available', () => {
      const sender = { transport: { foo: 'bar' } };
      pc.getSenders = () => [sender];
      const transport = toTest();
      assert.deepEqual(transport, sender.transport);
    });
  });

  context('PeerConnection.prototype.getOrCreateDTMFSender', () => {
    const METHOD = PeerConnection.prototype.getOrCreateDTMFSender;
    const DTMF_SENDER = 'dtmf sender';

    let toTest = null;
    let context = null;
    let pc = null;

    beforeEach(() => {
      pc = {
        createDTMFSender: sinon.stub().returns(DTMF_SENDER),
        getLocalStreams: sinon.stub().throws(new Error('Override this'))
      };
      context = {
        _getAudioTracks: sinon.stub().throws(new Error('Override this')),
        _dtmfSender: false,
        _dtmfSenderUnsupported: false,
        version: {
          pc
        },
        _log: log,
      };
      toTest = METHOD.bind(context);
    });

    it('Should return dtmf sender early when it is truthy', () => {
      context._dtmfSender = 'truthy';
      assert.deepStrictEqual(toTest(), 'truthy');
    });

    it('Should return null early when dtmf sender is not supported', () => {
      context._dtmfSenderUnsupported = 'truthy';
      assert.deepStrictEqual(toTest(), null);
      assert.equal(context._getAudioTracks.called, false);
    });

    it('Should return null when peer connection is not falsy', () => {
      context.version.pc = false;
      assert.deepStrictEqual(toTest(), null);
      assert.equal(context._getAudioTracks.called, false);
      assert(context._log.warn.calledWith('No RTCPeerConnection available to call createDTMFSender on'));
    });

    xit('Should return null and set dtmf unsupported true when createDTMFSender is not a function', () => {
      pc.createDTMFSender = false;
      pc.getLocalStreams.returns([]);
      assert.deepStrictEqual(toTest(), null);
      assert(context._log.info.calledWith('No local audio MediaStreamTrack available on the ' +
        'RTCPeerConnection to pass to createDTMFSender'));
      assert.equal(context._getAudioTracks.called, false);
    });

    xit('Should return null when there are not any local streams', () => {
      pc.getLocalStreams.returns([]);
      assert.deepStrictEqual(toTest(), null);
      assert(pc.getLocalStreams.calledWithExactly());
      assert.equal(context._getAudioTracks.called, false);
      assert(context._log.info.calledWith('No local audio MediaStreamTrack available on the RTCPeerConnection to pass to createDTMFSender'));
    });

    xit('Should return null when any of the local streams getAudioTracks does not have tracks', () => {
      pc.getLocalStreams.returns(['stream1', 'stream2', 'stream3']);
      context._getAudioTracks.returns([]);

      assert.deepStrictEqual(toTest(), null);
      assert(pc.getLocalStreams.calledWithExactly());
      assert(context._getAudioTracks.calledWithExactly('stream1'));
      assert(context._getAudioTracks.calledWithExactly('stream2'));
      assert(context._getAudioTracks.calledWithExactly('stream3'));
      assert(context._log.info.calledWith('No local audio MediaStreamTrack available on the RTCPeerConnection to pass to createDTMFSender'));
    });

    xit('Should find first available track from all local streams and createDTMFSender from it', () => {
      pc.getLocalStreams.returns(['stream1', 'stream2', 'stream3']);
      context._getAudioTracks.returns(['track1', 'track2']);

      assert.deepStrictEqual(toTest(), DTMF_SENDER);
      assert(pc.getLocalStreams.calledWithExactly());
      assert(context._log.info.calledWith('Creating RTCDTMFSender'));
      assert(pc.createDTMFSender.calledWithExactly('track1'));
      assert(context._getAudioTracks.calledWithExactly('stream1'));
      assert.equal(context._getAudioTracks.calledWithExactly('stream2'), false);
      assert.equal(context._getAudioTracks.calledWithExactly('stream3'), false);
      assert.deepStrictEqual(context._dtmfSender, DTMF_SENDER);
    });
  });

  context('PeerConnection.prototype._stopStream', () => {
    const METHOD = PeerConnection.prototype._stopStream;

    let toTest = null;
    let context = null;
    let stub = null

    beforeEach(() => {
      stub = sinon.stub();
      context = {
        _audioHelper: {
          _stopDefaultInputDeviceStream: stub
        }
      };
      toTest = METHOD.bind(context);
    });

    it('should stop the default stream it opened', () => {
      context._openedInput = 'opened input';
      toTest();
      sinon.assert.calledOnceWithExactly(stub, 'opened input');
      assert.strictEqual(context._openedInput, null);
    });

    it('should not stop a stream it did not open', () => {
      context.stream = 'cloned app stream';
      toTest();
      sinon.assert.notCalled(stub);
    });
  });

  context('PeerConnection.prototype._setupPeerConnection', () => {
    const METHOD = PeerConnection.prototype._setupPeerConnection;
    const ICE_SERVERS = {many: 'ice', servers: 'here'};
    const STREAM = 'stream';
    const MESSAGE = 'error message';
    const ERROR = new Error(MESSAGE);

    const rtcpcFactory = function() {
      this.create = versionCreate;
      this.pc = versionPc;
    };

    let toTest = null;
    let context = null;
    let params = null;
    let sender = null;

    let versionCreate;
    let versionPc;

    let setCodecPreferences;
    let tempRTCRtpReceiver;

    beforeEach(() => {
      params = {
        foo: 'bar',
        encodings: [
          { priority: 'low', networkPriority: 'low' },
          { priority: 'low', networkPriority: 'low' },
        ]
      };
      sender = {
        getParameters: sinon.spy(() => Object.assign({ }, params)),
        setParameters: sinon.spy((p) => params = p),
      };
      setCodecPreferences = sinon.stub(),
      tempRTCRtpReceiver = root.RTCRtpReceiver;
      transceiver = {
        setCodecPreferences,
      };
      versionCreate = sinon.stub();
      versionPc = {
        addStream: sinon.stub(),
        close: sinon.stub(),
        getSenders: () => [sender],
        getTransceivers: () => [transceiver],
      };
      context = {
        _audioHelper: {
          _maybeCreateRemoteProcessedStream: sinon.stub(),
        },
        codecPreferences: ['pcmu', 'opus'],
        options: {
          rtcpcFactory
        },
        stream: STREAM,
        _fallbackOnAddTrack: sinon.stub(),
        _isSinkSupported: true,
        _log: log,
        _onAddTrack: sinon.stub(),
        _startPollingVolume: sinon.stub(),
      };
      toTest = METHOD.bind(context, ICE_SERVERS);
    });

    afterEach(() => {
      root.RTCRtpReceiver = tempRTCRtpReceiver;
    });

    it('Should create new version everytime', () => {
      // Make sure a new reference is created each time
      assert(toTest() !== toTest());
    });

    it('Should set callback on version pc onaddstream when create and addstream do not throw error', () => {
      assert.deepStrictEqual(toTest(), new rtcpcFactory());
      assert(versionCreate.calledWithExactly(ICE_SERVERS));
      assert(versionPc.addStream.calledWithExactly(STREAM));
      assert.equal(typeof versionPc.onaddstream, 'function');
    });

    it('Should not create onaddstream callback function when version create throws error', () => {
      versionCreate.throws(ERROR);
      assert.throws(toTest, Error, MESSAGE);
      assert(versionCreate.calledWithExactly(ICE_SERVERS));
      assert.equal(versionPc.addStream.called, false);
      assert.equal(typeof versionPc.onaddstream, 'undefined');
      sinon.assert.notCalled(versionPc.close);
    });

    it('Should not create onaddstream callback function when pc addstream throws error', () => {
      versionPc.addStream.throws(ERROR);
      assert.throws(toTest, Error, MESSAGE);
      assert(versionCreate.calledWithExactly(ICE_SERVERS));
      assert(versionPc.addStream.calledWithExactly(STREAM));
      assert.equal(typeof versionPc.onaddstream, 'undefined');
      sinon.assert.calledOnce(versionPc.close);
    });

    it('Should call _onAddTrack when sink is supported', () => {
      const event = {stream: STREAM};
      assert.deepStrictEqual(toTest(), new rtcpcFactory());
      versionPc.onaddstream({stream: STREAM});
      assert.equal(typeof versionPc.onaddstream, 'function');
      assert.equal(context._remoteStream, STREAM);
      assert(context._onAddTrack.calledWithExactly(context, STREAM));
      assert.equal(context._fallbackOnAddTrack.called, false);
      assert(context._onAddTrack.calledOn(context));
      assert(context._startPollingVolume.calledWithExactly());
    });

    it('Should not call _onAddTrack when sink is not supported', () => {
      context._isSinkSupported = false;
      const event = {stream: STREAM};
      assert.deepStrictEqual(toTest(), new rtcpcFactory());
      versionPc.onaddstream({stream: STREAM});
      assert.equal(typeof versionPc.onaddstream, 'function');
      assert.equal(context._remoteStream, STREAM);
      assert(context._fallbackOnAddTrack.calledWithExactly(context, STREAM));
      assert(context._fallbackOnAddTrack.calledOn(context));
      assert.equal(context._onAddTrack.called, false);
      assert(context._startPollingVolume.calledWithExactly());
    });

    it('Should sort codec preferences', () => {
      root.RTCRtpReceiver = {
        getCapabilities: () => ({
          codecs: [
            {"mimeType": "audio/opus"},
            {"mimeType": "audio/red"},
            {"mimeType": "audio/G722"},
            {"mimeType": "audio/PCMU"},
            {"mimeType": "audio/PCMA"},
          ]
        }),
      };
      assert.deepStrictEqual(toTest(), new rtcpcFactory());
      assert(setCodecPreferences.calledWithExactly([
        { mimeType: 'audio/PCMU' },
        { mimeType: 'audio/opus' },
        { mimeType: 'audio/red' },
        { mimeType: 'audio/G722' },
        { mimeType: 'audio/PCMA' },
      ]));
    });

    it('Should apply codec preferences to the local SDP when there is no transceiver', () => {
      versionPc.getTransceivers = () => [];
      const version = toTest();
      assert.deepStrictEqual(version.localCodecPreferences, ['pcmu', 'opus']);
      sinon.assert.notCalled(versionPc.close);
      assert.equal(typeof versionPc.onaddstream, 'function');
    });

    describe('after creating audio outputs', () => {
      beforeEach(() => {
        clock = sinon.useFakeTimers();
        context = {
          ...context,
          onvolume: sinon.stub(),
          _audioContext: {},
          _remoteStream: {},
          _updateInputStreamSource: sinon.stub(),
          _updateOutputStreamSource: sinon.stub(),
          _createAnalyser: () => ({
            frequencyBinCount: 1,
            getByteFrequencyData: sinon.stub(),
          }),
          _startPollingVolume: sinon.stub().callsFake(() => {
            PeerConnection.prototype._startPollingVolume.call(context);
          }),
          util: { average: () => {} },
        };
        PeerConnection.prototype._setupPeerConnection.call(context, ICE_SERVERS);
        versionPc.onaddstream({stream: STREAM});
      });

      afterEach(() => {
        clock.restore();
      });

      it('should poll volume', () => {
        sinon.assert.calledOnce(context._startPollingVolume);
      });

      it('should emit volume events', () => {
        clock.tick(49);
        sinon.assert.notCalled(context.onvolume);
        clock.tick(1);

        for (let a = 0; a < 100; a++) {
          sinon.assert.callCount(context.onvolume, a + 1);
          clock.tick(50);
        }
      });
    });
  });

  describe('PeerConnection.prototype._setEncodingParameters', () => {
    const METHOD = PeerConnection.prototype._setEncodingParameters;
    const LOG = () => { };
    const STREAM = 'stream';
    const MESSAGE = 'error message';
    const ERROR = new Error(MESSAGE);

    let toTest = null;
    let context = null;
    let params = null;
    let sender = null;
    let version = null;

    beforeEach(() => {
      params = {
        foo: 'bar',
        encodings: [
          { priority: 'low', networkPriority: 'low' },
          { priority: 'low', networkPriority: 'low' },
        ]
      };
      sender = {
        getParameters: sinon.spy(() => Object.assign({ }, params)),
        setParameters: sinon.spy((p) => params = p),
      };
      version = {
        create: sinon.stub(),
        pc: {
          addStream: sinon.stub(),
        }
      };
      context = {
        _isSinkSupported: true,
        _sender: sender,
        options: { },
        stream: STREAM,
        log: LOG,
        _onAddTrack: sinon.stub(),
        _fallbackOnAddTrack: sinon.stub(),
        _startPollingVolume: sinon.stub(),
      };
      toTest = METHOD.bind(context, true);
    });

    it('Should set network priority to high when dscp is enabled', () => {
      toTest();
      assert.deepEqual(sender.setParameters.args[0][0], { foo: 'bar', priority: 'high', encodings: [
        { priority: 'high', networkPriority: 'high' },
        { priority: 'high', networkPriority: 'high' },
      ] });
    });

    it('Should leave network priority alone when dscp is disabled', () => {
      toTest = METHOD.bind(context, false);
      toTest();
      sinon.assert.notCalled(sender.setParameters);
    });
  });

  describe('PeerConnection.prototype._setupPeerConnection.mute', () => {
    const METHOD = PeerConnection.prototype.mute;

    let toTest = null;
    let context = null;

    beforeEach(() => {
      context = {
        stream: {
          audioTracks: [{}]
        }
      };
      toTest = METHOD.bind(context);
    });

    it('Should set .isMuted to the boolean passed', () => {
      toTest(true);
      assert(context.isMuted);
      toTest(false);
      assert(!context.isMuted);
    });

    it('Should set track.enabled to the opposite of the boolean passed', () => {
      toTest(true);
      assert(!context.stream.audioTracks[0].enabled);
      toTest(false);
      assert(context.stream.audioTracks[0].enabled);
    });
  });

  describe('PeerConnection.prototype._handleAudioProcessorEvent', () => {
    const METHOD = PeerConnection.prototype._handleAudioProcessorEvent;

    let toTest = null;
    let context = null;
    let maybeCreateRemoteProcessedStream = null;
    let masterAudioPlay = null;
    let defaultAudioPlay = null;

    beforeEach(() => {
      maybeCreateRemoteProcessedStream = sinon.stub().returns(Promise.resolve('processed stream'));
      masterAudioPlay = sinon.stub();
      defaultAudioPlay = sinon.stub();
      context = {
        _audioHelper: {
          _maybeCreateRemoteProcessedStream: maybeCreateRemoteProcessedStream,
        },
        _log: log,
        _masterAudio: {
          paused: true,
          play: masterAudioPlay,
          srcObject: null,
        }, 
        _remoteStream: {},
        outputs: new Map([
          ['default',
            {
              audio: {
                paused: true,
                play: defaultAudioPlay,
                srcObject: null,
              },
            }
          ],
        ]),
      };
      toTest = METHOD.bind(context);
      wait = () => new Promise(r => setTimeout(r, 0));
    });

    describe('when isRemote is false', () => {
      it('should return without processing if addProcessor is true', () => {
        toTest(false, true);
        sinon.assert.notCalled(maybeCreateRemoteProcessedStream);
      });
      it('should return without processing if addProcessor is false', () => {
        toTest(false, false);
        sinon.assert.notCalled(maybeCreateRemoteProcessedStream);
      });
    });

    describe('when isRemote is true', () => {
      it('should return without processing if no remote stream', () => {
        context._remoteStream = null;
        toTest(true, true);
        sinon.assert.notCalled(maybeCreateRemoteProcessedStream);
      });

      it('should set audio source for master audio', () => {
        toTest(true, true);
        return wait().then(() => {
          sinon.assert.calledWith(context._log.info,
            'Setting audio source for master audio.');
          sinon.assert.calledOnce(maybeCreateRemoteProcessedStream);
          sinon.assert.calledOnce(masterAudioPlay);
        });
      });

      it('should set default audio source when master audio does not exist', () => {
        context._masterAudio = null;
        toTest(true, true);
        return wait().then(() => {
          sinon.assert.calledWith(context._log.info,
            'No master audio. Setting audio source for default audio output.');
          sinon.assert.calledOnce(maybeCreateRemoteProcessedStream);
          sinon.assert.calledOnce(defaultAudioPlay);
        });
      });

      it('should update audio source when addProcessor is true', () => {
        toTest(true, true);
        return wait().then(() => {
          sinon.assert.calledWith(context._log.info,
            'Successfully updated audio source with processed stream');
        });
      });

      it('should update audio source when addProcessor is false', () => {
        toTest(true, false);
        return wait().then(() => {
          sinon.assert.calledWith(context._log.info,
            'Successfully reverted audio source to original stream');
        });
      });

      it('should log error when setAudioSource fails, and addProcessor is true', () => {
        context._masterAudio.srcObject = undefined;
        toTest(true, true);
        return wait().then(() => {
          sinon.assert.calledWith(context._log.error,
            'Failed to update audio source');
        });
      });

      it('should log error when setAudioSource fails, and addProcessor is false', () => {
        context._masterAudio.srcObject = undefined;
        toTest(true, false);
        return wait().then(() => {
          sinon.assert.calledWith(context._log.error,
            'Failed to revert audio source');
        });
      });
    });
  });
});
