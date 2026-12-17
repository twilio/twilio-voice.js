:warning: **Important**: If you are upgrading to version 2.3.0 or later and have firewall rules or network configuration that blocks any unknown traffic by default, you need to update your configuration to allow connections to the new DNS names and IP addresses. Please refer to this [changelog](#230-january-23-2023) for more details.

2.19.3 (In Progress)
====================

Bug Fixes
---------

- Fixed an [issue](https://github.com/twilio/twilio-voice.js/issues/460) where the SDK's own input device recovery after a device change could raise unhandled promise rejections that the application could not catch, such as `InvalidArgumentError: Device not found: default` or a `getUserMedia` error like `NotReadableError`. These appeared when a microphone was unplugged or replugged, including during a call. A failed recovery is now logged as a warning instead. Thanks @ifabijanovic for reporting this.

- Fixed an issue where a call reconnecting its media could send dozens of ICE restart reinvites in about a second. Twilio then rate limited them with error `31206` and closed the signaling connection, which unregistered the `Device`, and the call failed with error `53405`. This happened when a second ICE restart started before the first was answered: Chrome and Safari report ICE gathering as complete before the new candidates arrive, which the SDK read as a gathering failure, so it restarted again. The SDK now runs one ICE restart at a time, and ends a restart that has not connected within 15 seconds so that the next one can start.

- Fixed an [issue](https://github.com/twilio/twilio-voice.js/issues/496) where a registered `Device` stayed `unregistered` and missed incoming calls after signaling reconnected, if the first reconnect attempt also dropped or the page entered the back/forward cache while signaling was down. A `Device` unregistered with `device.unregister()` also no longer registers again after `device.updateToken()` or a signaling reconnect. Thanks @jingerso for reporting this and proposing the fix.

- Fixed an [issue](https://github.com/twilio/twilio-voice.js/issues/464) where overlapping speaker device changes during a call, such as calling `speakerDevices.set()` twice in quick succession, could fail with `TypeError: Cannot read properties of undefined (reading 'audio')` or play the call's audio twice through the same device. Changes are now applied one at a time. A single change that removed two speakers, including the one playing the call's audio, could also leave the audio playing on a removed speaker. Thanks @ifabijanovic for reporting this.

- Fixed an issue where the Promise returned by `speakerDevices.set()` never settled when it was called before an outgoing call's audio arrived, or when a remote `AudioProcessor` failed to create its processed stream.

2.19.2 (December 16, 2026)
==========================

Bug Fixes
---------

- Fixed a cause of an [issue](https://github.com/twilio/twilio-voice.js/issues/494) where `tokenWillExpire` was sometimes not emitted for a token passed to `device.updateToken()`, so the token expired with error `20104`. A timer left over from an earlier token, after a signaling reconnect or an earlier `updateToken()` call, could emit a repeated `tokenWillExpire` and cancel the timer for the new token. A new timer now replaces any pending one, and `device.destroy()` clears it.

- Fixed an issue where calling `device.updateToken()` during a call sent a signaling reconnect for that call although the signaling connection never dropped. Each update briefly interrupted incoming audio, and several updates in quick succession could fail the call with error `31000` while the other party stayed connected with no audio. This has happened since 2.1.0. A call now sends a signaling reconnect only after its signaling connection was lost, and only once each time, including when the token is updated while the call is reconnecting.

- Fixed an [issue](https://github.com/twilio/twilio-voice.js/issues/376) where setting the `maxAverageBitrate` option produced a malformed Opus `a=fmtp` line in the SDP, with `;maxaveragebitrate` added after the line's carriage return. Chrome re-serializes the SDP and hid the problem, but WebRTC redirection layers that pass the SDP through as-is, such as Citrix HDX, sent it unchanged, so outgoing calls failed with error `31000` and incoming calls with `31100`. The parameter is now added before the line ending.

- Fixed an issue where no call could start under WebRTC redirection layers such as Citrix HDX, which return no transceivers right after the local track is added. Since 2.15.0, the SDK applied `codecPreferences` to the first transceiver and threw a `TypeError` before the call was placed. When no transceiver is available, the SDK now orders the codecs in the local SDP instead.

2.19.1 (December 3, 2026)
=========================

Security Fix
------------

- Fixed a security vulnerability in the `edge` option ([GHSA-m386-v9h7-m598](https://github.com/twilio/twilio-voice.js/security/advisories/GHSA-m386-v9h7-m598)). In versions 2.0.0 through 2.19.0, the SDK built the signaling and Insights hostnames from the `edge` value without validating it. A crafted value could make the SDK connect to a server outside Twilio's infrastructure, exposing the application's access token and potentially allowing unauthorized access to microphone audio. Your application is exposed if a value someone other than you can influence reaches the `edge` option of `new Device()`, `device.updateOptions()` or `PreflightTest`. Examples include a URL query parameter, a form field or other user input. If your application doesn't set `edge`, or sets it only to fixed values from the [list of edge locations](https://www.twilio.com/docs/global-infrastructure/edge-locations), it isn't exposed through this option. We still recommend that every application upgrade to 2.19.1.

  The `edge` option is now validated. An empty array, or a value containing anything other than letters, digits and hyphens, now throws `InvalidArgumentError` from the `Device` constructor and `device.updateOptions()`, and fails a `PreflightTest` with that error. All documented edge locations, including Interconnect edges, are unaffected. If the edge or home region in the signaling server's `connected` message fails the same check, the SDK ignores it and uses the default host.

Changes
-------

- Added the `sao-paulo-ix` Interconnect edge to `Edge`.

2.19.0 (November 12, 2026)
==========================

Improvements
------------

- Insights events published by the SDK now include `signaling_connection_id` when provided by the signaling server in its `connected` message, improving telemetry and event correlation.

- Insights events are now buffered in memory when the gateway is unknown or temporarily unreachable, and retried once connectivity is restored. The buffer holds up to 200 events, dropping the oldest events when full, and an event is not sent if it is older than 5 minutes when it would be sent. Events are delivered oldest first. Network errors, HTTP 5xx, and HTTP 429 responses are retried with exponential backoff and full jitter, with the maximum delay between attempts growing from 1 to 30 seconds, and the `Retry-After` header of an HTTP 429 or 503 response is honored when the gateway exposes it. After the gateway recovers, buffered events are sent at most one every 200 ms. Buffered events are preserved across `device.updateOptions()` calls but are lost when the page closes. When `device.destroy()` is called, each buffered event is sent one final time, without retries, and dropped if that send fails or the gateway is still unknown. Delivery is at least once, so duplicate events are possible. Buffered events are sent with the access token current at send time; when `device.updateToken()` is called with a token for a different account or identity, or with a token that cannot be decoded, buffered events are dropped, while a token refresh for the same identity keeps them.

  Additionally, Insights gateway HTTP errors are now properly reported, allowing `PreflightTest` to emit the `insights-connection-error` warning.

- Errors that happen outside a call are now sent to Insights. Error-level Insights events were previously dropped when they had no call, so errors raised while no call was active never reached Insights. This covers the errors the `Device` emits from the signaling connection, such as token errors, connection errors and error messages from the signaling server, and the `31400` error for a malformed incoming call invite. Signaling errors that carry the CallSid of a pending incoming call are sent with that call. Events below error level still require a call. Nothing is sent when `publishEvents` is `false`.

  Transport errors (`31000`, `31005` and `31009`) repeat on every reconnect attempt while the signaling connection is down, so only the first one is sent each time the connection is lost. That event carries the `signaling_connection_id` of the connection that was lost, including when the error comes from a reconnect attempt after the connection closed. The `Device` still emits `error` for every one.

  Note: errors raised before the first signaling `connected` message are sent only if the Insights gateway host is known. Without the `eventgw` option, they are buffered and sent only if the `Device` connects within 5 minutes; otherwise they are dropped. An error caused by an invalid token is sent with that token, so the gateway can reject it.

Bug Fixes
---------

- Fixed an issue where an exception thrown by an application's `PreflightTest` `warning` listener while handling the `insights-connection-error` warning caused the warning to be emitted again, twice for one failed Insights request. The warning is now emitted at most once per test. The exception is still raised as an unhandled promise rejection, as before, and is now also written to the SDK log at error level.

- Fixed an issue where losing the signaling transport before a call received a signaling-reconnect token left its media open and the Device busy with a closed call. The SDK now closes the media and emits `disconnect`, releasing the active-call slot so a later `device.connect()` is not rejected with `InvalidStateError`. Calls with a reconnect token retain their existing recovery behavior. Thanks @ip4422 for your [contribution](https://github.com/twilio/twilio-voice.js/pull/482).

- Fixed an issue where a `Device` could end up with two open calls. An incoming call only counted as the `Device`'s active call once its media was connected, which can take several seconds while waiting on `getUserMedia`. Accepting a second incoming call in that window did not disconnect the first, and with `allowIncomingWhileBusy: false` a new incoming call was still surfaced. An accepted incoming call now becomes the active call as soon as `accept()` is called, as outgoing calls already did. While it connects, the `Device` now treats it as active: `device.isBusy` is `true`, `device.connect()` rejects with `InvalidStateError`, `device.audio.unsetInputDevice()` rejects with `InvalidStateError` when an input device is set, an `edge`-changing `device.updateOptions()` throws `InvalidStateError`, `device.audio.setInputDevice()` switches the connecting call's microphone, another incoming call is surfaced without a ringtone (or ignored when `allowIncomingWhileBusy` is `false`), and `closeProtection` prompts before the page unloads. Accepting an incoming call while `device.connect()` is still creating its call also no longer leaves both calls open, for example when `device.connect()` is called from the `disconnect` handler of the call being replaced; the outgoing call replaces the accepted one. While `accept()` replaces a call, that call's `disconnect` handlers still see the `Device` idle: a call they accept or connect replaces the accepting one, and `device.disconnectAll()` there ends it.

- Fixed an issue where a `Call` emitted `disconnect` twice when it was disconnected while its microphone was still being acquired, for example by calling `call.disconnect()` right after `call.accept()` or `device.connect()`. The second event fired once `getUserMedia` resolved. `disconnect` is now emitted once, and the `Call` no longer emits an `error` if `getUserMedia` then fails.

- Fixed an issue where an incoming call whose offer the browser rejected never emitted an `error` and stayed connecting after `accept()`. It now disconnects and emits error `53402` (`ClientRemoteDescFailed`). An incoming call also now disconnects when creating its answer fails, where it previously emitted the same error but stayed connecting. An incoming call that is disconnected while its answer is being created no longer emits this error afterwards.

- Fixed an issue where a `Call` whose `RTCPeerConnection` could not be created or set up, for example because `rtcConfiguration` lists a TURN server without credentials, stayed connecting without emitting anything. It now disconnects and emits error `31000`.

- Fixed issues where the SDK left a microphone track running or stopped the wrong one. A call that ended while its microphone was still being acquired could leave that microphone on, and with a local `AudioProcessor` a call could leave its raw microphone track running. When the default microphone was lost during a call, the SDK reacquired it and then stopped the new track, leaving the call silent. A call that ended while its microphone was being acquired also no longer destroys the next call's remote processed stream once `getUserMedia` resolves, and a local `AudioProcessor` removed while it was creating a call's processed stream no longer keeps processing that call's audio.

- Fixed an issue where error `31402` (`AcquisitionFailedError`) did not include the underlying error. It is now set as `originalError`, for example the error from a local `AudioProcessor` that failed to create its processed stream.

- Fixed an issue where `device.updateOptions()` threw `Cannot change Edge while on an active Call` but still stored the new options. Retrying the same edge after the call ended found no change and kept the signaling stream on the previous edge, and a signaling connection opened later, for example after the previous one closed, could use the rejected edge. A rejected `updateOptions()` call now leaves the `Device` options unchanged. This also applies when `updateOptions()` throws for an invalid `edge`, which previously made later `updateOptions()` calls throw until a valid `edge` was passed. Thanks @RaphaelFakhri for your [contribution](https://github.com/twilio/twilio-voice.js/pull/481).

- Fixed an [issue](https://github.com/twilio/twilio-voice.js/issues/459) where a call that ended while its microphone was being switched, by `device.audio.setInputDevice()` or by the SDK's own recovery after the active microphone was lost, produced `InvalidStateError: Failed to execute 'replaceTrack' on 'RTCRtpSender': The peer connection is closed.` The SDK's recovery surfaced it as an unhandled promise rejection. `setInputDevice()` rejected with it and left the new microphone open without selecting it. On Firefox, `setInputDevice()` could instead never settle, and every later `device.connect()` waited on it indefinitely. The switch now completes for future calls instead.

- Fixed an issue where Voice Insights did not receive the `dtls-transport-state` `closed` event when a call ended on Chrome 154 and later or on Firefox. These browsers do not fire the DTLS transport's `statechange` event when the SDK closes the `RTCPeerConnection`, so the SDK now reports the `closed` state itself.

2.18.5 (September 10, 2026)
===========================

Bug Fixes
---------

- Fixed an [issue](https://github.com/twilio/twilio-voice.js/issues/458) where losing an audio output device during a call caused an unhandled promise rejection. On browsers without audio output selection, such as Chrome on Android, `OutputDeviceCollection.delete()` attempted a sink change that can never apply there, raising `NotSupportedError` without affecting call audio; it no longer attempts one. On browsers that do support selection, a failed switch to the fallback device is now logged as a warning. Thanks @ifabijanovic for reporting this.

  Note: on browsers without audio output selection, `device.audio.speakerDevices.get()` and `ringtoneDevices.get()` now stay empty after a device is lost instead of reporting `default`.

- Fixed an issue where the SDK emitted a false `AccessTokenInvalid (20101)` error on a still valid access token after the signaling WebSocket dropped. Registration messages that failed to send while the connection was down were queued and replayed immediately after reconnecting, before the server had validated the token, and the server rejected them with error `31204`. Registration messages are no longer queued, and a re-registration that fails because the connection dropped again is now logged as a warning instead of surfacing as an unhandled promise rejection. The `Device` already re-registers once the signaling connection is re-established, so registration recovery is unchanged.

- Fixed an issue where the periodic registration timer kept running while the signaling connection was down. A registration that fired after the WebSocket reopened but before the server validated the access token was rejected with error `31204` and surfaced as a false `AccessTokenInvalid (20101)`, the same symptom as the issue above. The timer now stops when the signaling stream goes offline, and re-registering on reconnect restarts it, so the registration cadence is unchanged.

2.18.4 (August 31, 2026)
========================

Bug Fixes
---------

- Fixed an [issue](https://github.com/twilio/twilio-voice.js/issues/272) where a pause character (`w`) in `call.sendDigits()` paused the DTMF tones played back to the caller for a different length of time than the tones sent to the recipient, so the two drifted apart, and the gap grew with each `w`. This is common in PIN and IVR entry such as `sendDigits('1w1234')`. Local playback now stays in step with the recipient for up to two digits before a `w`. Longer runs still lag, because those tones take longer to play locally than the 500ms pause allows. Thanks @a-lindsay for reporting this.

- Fixed an [issue](https://github.com/twilio/twilio-voice.js/issues/446) where the `Device` was permanently destroyed when Chrome restored a page from the back/forward cache (BFCache) in Chrome 149+. When a page is cached (and no calls are active), the `Device` now closes its signaling connection instead of destroying itself, and reconnects and re-registers when the page is restored. Normal page unloads still destroy the `Device`, and a `Device` you destroy yourself is never revived. Thanks @anene for reporting this.

  Note: during a BFCache round-trip, the `Device` emits `unregistered` when the page is cached and `registered` again when it is restored. If your app shows registration status in the UI, expect it to briefly flip to unregistered and back.

2.18.3 (May 11, 2026)
=====================

Bug Fixes
---------

- Fixed an issue where preflight report samples contained `NaN` or `undefined` values for `bytesSent`, `packetsSent`, `bytesReceived`, `packetsReceived`, `packetsLost`, and `jitter` when running on Chrome 141+. Starting in Chrome 141, the `outbound-rtp` stats entry is omitted from `RTCPeerConnection.getStats()` while ICE has not yet connected; counter fields are now initialized to `0` so the sample shape matches pre-141 behavior.

2.18.2 (April 21, 2026)
=======================

Bug Fixes
---------

- Fixed an issue where multiple PeerConnections are created when `device.connect()` is called multiple times.
- Fixed an issue where the `docs:ts` build fails when the repository is inside a monorepo or workspace due to TypeDoc picking up conflicting `@types` from parent `node_modules`. Thanks @taf2 for your [contribution](https://github.com/twilio/twilio-voice.js/pull/416).

2.18.1 (March 17, 2026)
=======================

Bug Fixes
---------

- Fixed an [issue](https://github.com/twilio/twilio-voice.js/issues/406) where `Device` constructor registers deprecated unload event listener, causing Permissions Policy violation in Chrome 146+. Thanks @lorandcompany for your [contribution](https://github.com/twilio/twilio-voice.js/pull/407).

2.18.0 (January 5, 2026)
========================

Improvements
------------

Previously, the SDK relied solely on a backoff mechanism when reconnecting the signaling connection. With this update, the SDK will use a server-provided `Retry-After` value, if available, when a connection attempt is rejected.

2.17.0 (December 1, 2025)
=========================

New Features
------------

### Remote Audio Processor APIs

In version 2.9.0, the SDK introduced the Audio Processor APIs, allowing access to raw audio input and enabling modifications to audio data before it is sent to Twilio. This release also extends similar capabilities to remote audio streams, giving developers the ability to modify audio before it is played on the speaker.

With these enhancements, a range of client-side audio use cases can now be implemented more easily, including:

- Background noise removal using any noise cancellation library of your choice
- Custom audio filters
- AI-powered audio classification
- ...and much more!

Please visit this [page](https://twilio.github.io/twilio-voice.js/interfaces/AudioProcessor.html) for more details about the Audio Processor APIs.

**Example**

```ts
import { AudioProcessor, Device } from '@twilio/voice-sdk';

class OutputAudioProcessor implements AudioProcessor {
  async createProcessedStream(stream: MediaStream): Promise<MediaStream> {
    // Implementation 
  }

  async destroyProcessedStream(stream: MediaStream): Promise<void> {
    // Cleanup
  }
}

const processor = new OutputAudioProcessor();
const device = new Device(token, options);

// Pass “true” as second argument to apply processor to remote output audio stream
await device.audio.addProcessor(processor, true);
// To remove it later:
// device.audio.removeProcessor(processor, true);
```

2.16.0 (September 25, 2025)
===========================

ECMAScript Module Support GA
----------------------------

The experimental ESM support introduced in `2.7.0` has been fully integrated is now included by default in the SDK. ESM is no longer experimental and now considered Generally Available (GA). You no longer need to import a separate path and should now work with the standard import:
```typescript
import { Device } from '@twilio/voice-sdk';
```

Changes
-------

- Removed support for the deprecated Plan-B SDP semantics.
- Removed outdated tests.

2.15.0 (July 14, 2025)
======================

Changes
-------

- Replaced SDP munging with the [setCodecPreferences](https://developer.mozilla.org/en-US/docs/Web/API/RTCRtpTransceiver/setCodecPreferences) API for setting preferred codecs in the SDK.

2.14.0 (June 25, 2025)
======================

Changes
-------

- Upgraded Typescript dependency to 5.x
- Replaced Karma test runner with Cypress
- Added `@types/events` as a dependency. This resolves issues regarding missing Intellisense hinting for SDK objects that extend EventEmitters.

Bug Fixes
---------

- Fixed `md5` and `rtcpeerconnection-shim` build warnings (as reported in this [Github Issue](https://github.com/twilio/twilio-voice.js/issues/260)) when using the Twilio Voice JS SDK in an Angular webapp. See our [Common Issues document](./COMMON_ISSUES.md#build-warnings-with-angular) for more information.

2.13.0 (May 6, 2025)
====================

New Features
------------

In version `2.5.0`, the SDK introduced a mechanism to override WebRTC APIs, enabling support for redirection technologies like [Citrix HDX](https://www.citrix.com/solutions/vdi-and-daas/hdx/what-is-hdx.html). In this release, the SDK extends this capability by allowing the override of the native [MediaStream](https://developer.mozilla.org/en-US/docs/Web/API/MediaStream) API, making it possible to create custom media streams tailored for such environments. Please check this [page](https://www.twilio.com/docs/voice/sdks/javascript/best-practices#webrtc-api-overrides) for an example.

2.12.4 (March 12, 2025)
=======================

Bug Fixes
---------

- Fixed an [issue](https://github.com/twilio/twilio-voice.js/issues/309) where `device.destroy()` does not work for Chrome Extension V3.
- Addressed an issue where the `publisher` would be `null` upon destruction of an `AudioProcessorObserver`.

Changes
-------

- Added an API for testing `PreflightTest` in realms other than prod. Users can now pass `chunderw` and `eventgw` values within the options object when constructing a `PreflightTest`. Note that these new options are meant for internal testing by Twilio employees only, and should not be used otherwise.

2.12.3 (December 3, 2024)
=========================

Bug Fixes
---------

- Fixed an issue where the `originalError` property is not populated when a general `ConnectionError (31005)` happens.

2.12.2 (November 12, 2024)
==========================

Bug Fixes
---------

- Fixed an issue where the `chunderw` parameter is not being used during signaling reconnection. Note that this parameter is intended solely for testing purposes.

2.12.1 (August 30, 2024)
========================

Bug Fixes
---------

- Fixed an issue where calling `device.connect()` without waiting for the promise to get resolved, then calling `device.audio.setInputDevice()` right away results in an `AcquisitionFailedError`.

2.12.0 (August 26, 2024)
========================

New Features
------------

### Call Message Events

The Call Message Events, originally released in 2.2.0, has been promoted to GA. This release includes the following **breaking changes**.

- [Call.Message.messageType](https://twilio.github.io/twilio-voice.js/interfaces/voice.call.message.html) has been converted from `Call.MessageType` enum to `string`.
- Call Message related errors are now emitted via [call.on('error', handler(twilioError))](https://twilio.github.io/twilio-voice.js/classes/voice.call.html#errorevent) instead of [device.on('error', handler(twilioError))](https://twilio.github.io/twilio-voice.js/classes/voice.device.html#errorevent).
- A new error, [31210](https://www.twilio.com/docs/api/errors/31210), has been added to the SDK. This new error is emitted via [call.on('error', handler(twilioError))](https://twilio.github.io/twilio-voice.js/classes/voice.call.html#errorevent) after calling the [sendMessage](https://twilio.github.io/twilio-voice.js/classes/voice.call.html#sendmessage) API with an invalid [Call.Message.messageType](https://twilio.github.io/twilio-voice.js/interfaces/voice.call.message.html).
- Fixed an issue where the wrong error code `31209` is raised if the payload size of a Call Message Event exceeds the authorized limit. With this release, `31212` is raised instead.

2.11.3 (August 21, 2024)
========================

Bug Fixes
---------

- Fixed an issue where `PreflightTest` throws an error when `RTCIceCandidateStatsReport` is not available. Thanks @phi-line for your [contribution](https://github.com/twilio/twilio-voice.js/pull/280).

Improvements
------------

- The SDK now updates its internal device list when the microphone permission changes.

2.11.2 (June 26, 2024)
======================

- Fixed an issue where an `AcquisitionFailedError` is raised when making a call while a `setInputDevice` invocation is still in progress. The following snippet will reproduce the issue.
  ```js
  // Call setInputDevice without waiting for it to resolve e.g. using 'await'
  device.audio.setInputDevice(id);

  // Calling device.connect immediately raises an AcquisitionFailedError error
  device.connect(...);
  ```

2.11.1 (May 30, 2024)
====================

Bug Fixes
---------

- Fixed an [issue](https://github.com/twilio/twilio-voice.js/issues/256) where the input stream stops working after changing the default input device. Thanks @varunm0503 for your [contribution](https://github.com/twilio/twilio-voice.js/pull/267).

- Fixed an echo [issue](https://github.com/twilio/twilio-voice.js/pull/239) where the audio output is duplicated after the device permission is granted. Thanks @kmteras for your [contribution](https://github.com/twilio/twilio-voice.js/pull/239).

2.11.0 (May 2, 2024)
====================

New Features
------------

### Chrome Extensions Manifest V3 Support

In Manifest V2, [Chrome Extensions](https://developer.chrome.com/docs/extensions) have the ability to run the Voice JS SDK in the background when making calls. But with the introduction of [Manifest V3](https://developer.chrome.com/docs/extensions/develop/migrate/what-is-mv3), running the Voice JS SDK in the background can only be achieved through service workers. Service workers don't have access to certain features such as DOM, getUserMedia, and audio playback, making it impossible to make calls with previous versions of the SDK.

With this new release, the SDK can now run in a service worker context to listen for incoming calls or initiate outgoing calls. When the call object is created, it can be forwarded to an [offscreen document](https://developer.chrome.com/docs/extensions/reference/api/offscreen) where the SDK has access to all the necessary APIs to fully establish the call. Check our [example](extension) to see how this works.

### Client side incoming call forwarding and better support for simultaneous calls

Prior versions of the SDK support simultaneous outgoing and incoming calls using different [identities](https://www.twilio.com/docs/iam/access-tokens#step-3-generate-token). If an incoming call comes in and the `Device` with the same identity is busy, the active call needs to be disconnected before accepting the incoming call. With this new release of the SDK, multiple incoming calls for the same identity can now be accepted, muted, or put on hold, without disconnecting any existing active calls. This can be achieved by forwarding the incoming call to a different `Device` instance. See the following new APIs and example for more details.

#### New APIs
- [Call.connectToken](https://twilio.github.io/twilio-voice.js/classes/voice.call.html#connecttoken)
- [ConnectOptions.connectToken](https://twilio.github.io/twilio-voice.js/interfaces/voice.device.connectoptions.html#connecttoken)

#### Example

```js
// Create a Device instance that handles receiving of all incoming calls for the same identity.
const receiverDevice = new Device(token, options);
await receiverDevice.register();

receiverDevice.on('incoming', (call) => {
  // Forward this call to a new Device instance using the call.connectToken string.
  forwardCall(call.connectToken);
});

// The forwardCall function may look something like the following.
async function forwardCall(connectToken) {
  // For every incoming call, we create a new Device instance which we can
  // interact with, without affecting other calls.
  // IMPORTANT: The token for this new device needs to have the same identity
  // as the token used in the receiverDevice.
  const device = new Device(token, options);
  const call = await device.connect({ connectToken });

  // Destroy the device after the call is completed
  call.on('disconnect', () => device.destroy());
}
```

2.10.2 (February 14, 2024)
==========================

Bug Fixes
---------

- Fixed an [issue](https://github.com/twilio/twilio-voice.js/issues/67) where an error is thrown when `rtcConstraints` parameter is provided.
- Fixed an issue ([#118](https://github.com/twilio/twilio-voice.js/issues/118), [#210](https://github.com/twilio/twilio-voice.js/issues/210)) where certain calls are not ended right away after a page refresh.

2.10.1 (January 12, 2024)
=========================

Bug Fixes
---------

- Fixed an [issue](https://github.com/twilio/twilio-voice.js/issues/231) where `device.register()` does not return a promise rejection when the WebSocket fails to connect. Thank you @kamalbennani for your [contribution](https://github.com/twilio/twilio-voice.js/pull/232).
- Fixed an issue where audio processor insights events are not generated if there is an existing processed stream at the start of a call.

2.10.0 (January 5, 2024)
========================

Improvements
------------

- Added tags to client logs for easier filtering
- Added log statements to API calls and events for debugging purposes

Bug Fixes
---------

- Fixed an [issue](https://github.com/twilio/twilio-voice.js/issues/33) where updating token after signaling connection has gone offline causes an Invalid State error.
- Fixed an issue where `Device.Options.logLevel` is only accepting a `number` type. With this release, `strings` are now also allowed. See [Device.Options.logLevel](https://twilio.github.io/twilio-voice.js/interfaces/voice.device.options.html#loglevel) for a list of possible values.
- Fixed an [issue](https://github.com/twilio/twilio-voice.js/pull/218#issuecomment-1832496953) where `call.mute()` does not have an effect while the `call.status()` is either `ringing` or `connecting`. Thank you @zyzmoz for your [contribution](https://github.com/twilio/twilio-voice.js/pull/218).

2.9.0 (November 28, 2023)
=========================

New Features
------------

### Audio Processor APIs

The SDK now includes Audio Processor APIs, enabling access to raw audio input and the ability to modify audio data before sending it to Twilio. With this new feature, the following use cases can now be easily achieved on the client side:

- Background noise removal using a noise cancellation library of your choice
- Music playback when putting the call on hold
- Audio filters
- AI audio classification
- ... and more!

Please visit this [page](https://twilio.github.io/twilio-voice.js/interfaces/voice.audioprocessor.html) for more details about the Audio Processor APIs.

2.8.0 (October 16, 2023)
=======================

New Features
------------

- Added a new feature flag `enableImprovedSignalingErrorPrecision` to enhance the precision of errors emitted by `Device` and `Call` objects.

  ```ts
  const token = ...;
  const device = new Device(token, {
    enableImprovedSignalingErrorPrecision: true,
  });
  ```

  The default value of this option is `false`.

  When this flag is enabled, some errors that would have been described with a generic error code are now described with a more precise error code. With this feature, the following errors now have their own error codes. Please see this [page](https://www.twilio.com/docs/api/errors) for more details about each error.

  - Device Error Changes

    ```ts
    const device = new Device(token, {
      enableImprovedSignalingErrorPrecision: true,
    });
    device.on('error', (deviceError) => {
      // the following table describes how deviceError will change with this feature flag
    });
    ```

    | Device Error Name | Device Error Code with Feature Flag Enabled | Device Error Code with Feature Flag Disabled |
    | --- | --- | --- |
    | `GeneralErrors.ApplicationNotFoundError` | `31001` | `53000` |
    | `GeneralErrors.ConnectionDeclinedError` | `31002` | `53000` |
    | `GeneralErrors.ConnectionTimeoutError` | `31003` | `53000` |
    | `MalformedRequestErrors.MissingParameterArrayError` | `31101` | `53000` |
    | `MalformedRequestErrors.AuthorizationTokenMissingError` | `31102` | `53000` |
    | `MalformedRequestErrors.MaxParameterLengthExceededError` | `31103` | `53000` |
    | `MalformedRequestErrors.InvalidBridgeTokenError` | `31104` | `53000` |
    | `MalformedRequestErrors.InvalidClientNameError` | `31105` | `53000` |
    | `MalformedRequestErrors.ReconnectParameterInvalidError` | `31107` | `53000` |
    | `SignatureValidationErrors.AccessTokenSignatureValidationFailed` | `31202` | `53000` |
    | `AuthorizationErrors.NoValidAccountError` | `31203` | `53000` |
    | `AuthorizationErrors.JWTTokenExpirationTooLongError` | `31207` | `53000` |
    | `ClientErrors.NotFound` | `31404` | `53000` |
    | `ClientErrors.TemporarilyUnavilable` | `31480` | `53000` |
    | `ClientErrors.BusyHere` | `31486` | `53000` |
    | `SIPServerErrors.Decline` | `31603` | `53000` |

  - Call Error Changes

    ```ts
    const device = new Device(token, {
      enableImprovedSignalingErrorPrecision: true,
    });
    const call = device.connect(...);
    call.on('error', (callError) => {
      // the following table describes how callError will change with this feature flag
    });
    ```

    | Call Error Name | Call Error Code with Feature Flag Enabled | Call Error Code with Feature Flag Disabled |
    | --- | --- | --- |
    | `GeneralErrors.ConnectionDeclinedError` | `31002` | `31005` |
    | `AuthorizationErrors.InvalidJWTTokenError` | `31204` | `31005` |
    | `AuthorizationErrors.JWTTokenExpiredError` | `31205` | `31005` |

  _**IMPORTANT:** If your application logic currently relies on listening to the generic error code `53000` or `31005`, and you opt into enabling the feature flag, then your applicaton logic needs to be updated to anticipate the new error code when any of the above errors happen._

2.7.3 (October 6, 2023)
======================

Bug Fixes
---------

- Fixed an [issue](https://github.com/twilio/twilio-voice.js/issues/163) where, sometimes a TypeError is raised while handling an incoming call under the following circumstances:
  - Network interruptions
  - updating the token before accepting the call

2.7.2 (September 21, 2023)
=========================

_Updated November 1, 2023_

_We have identified an issue on Chromium-based browsers running on MacOS 14 (Sonoma) where the audio deteriorates during a call. This issue happens due to the excessive calls to MediaDevices: enumerateDevices() API. With this release, the SDK calls this API only when necessary to avoid audio deterioration._

Changes
-------

- Fixed an [issue](https://github.com/twilio/twilio-voice.js/issues/197) where audio in the Chrome browser is choppy when another application is also using the audio devices.
- Added missing documentation for the following events:
  - `call.on('ringing', handler)`
  - `call.on('warning', handler)`
  - `call.on('warning-cleared', handler)`
  - `device.on('destroyed', handler)`

2.7.1 (August 3, 2023)
======================

Bug Fixes
---------

- Fixed an issue where `call.sendMessage()` API throws an error if the SDK is imported as an [ECMAScript Module (ESM)](https://nodejs.org/api/esm.html) using the `@twilio/voice-sdk/esm` path.

2.7.0 (August 1, 2023)
======================

ECMAScript Module Support
-------------------------

Currently, the SDK is imported as a [CommonJS Module (CJS)](https://nodejs.org/api/modules.html) using the root path `@twilio/voice-sdk`. With this release, the SDK contains an **experimental feature** that allows it to be imported as an [ECMAScript Module (ESM)](https://nodejs.org/api/esm.html) using the `@twilio/voice-sdk/esm` path. As this is an experimental feature, some frameworks using bundlers like `Vite` and `Rollup` may not work. Full support for ESM will be available in a future release and will become the default import behavior of the SDK.

Example:

```ts
import { Device } from '@twilio/voice-sdk/esm';
```

2.6.1 (July 7, 2023)
====================

Changes
-------

- Fixed some security vulnerabilities shown by `npm audit`.
- Removed unused dependencies.
- Replaced deprecated dependencies.

Bug Fixes
---------

- Fixed an issue where custom DTMF sounds would not play. With this release, custom DTMF sounds should now play when configured during device initialization.

  ```ts
  const device = new Device(token, {
    sounds: {
      dtmf8: 'http://mysite.com/8_button.mp3',
      // Other custom sounds
    },
    // Other options
  });
  ```

- Fixed an [issue](https://github.com/twilio/twilio-voice.js/issues/178) where calling `device.updateOptions` would reset the `device.audio._enabledSounds` state.

2.6.0 (June 20, 2023)
=====================

Changes
-------

- The SDK now builds on NodeJS versions 16 and above without the `--legacy-peer-deps` flag.
- Removed usage of NodeJS modules from the SDK and some dependencies. With this change, the SDK should now work with some of the latest frameworks that use the latest versions of bundlers such as Vite and Webpack.
- The AudioPlayer dependency has been incorporated into the SDK as part of a migration. This change fixes an issue where source maps are not properly loaded.
- Removed unnecessary files from the generated npm package.
- Links to source maps are now included in the generated npm package.
- The `ws` package has been moved to `devDependencies`.
- The SDK no longer depends on the `xmlhttprequest` npm package.

2.5.0 (May 9, 2023)
===================

New Features
------------

### WebRTC API Overrides (Beta)

_Updated: This is now GA as of December 14, 2023_

The SDK now allows you to override WebRTC APIs using the following options and events. If your environment supports WebRTC redirection, such as [Citrix HDX](https://www.citrix.com/solutions/vdi-and-daas/hdx/what-is-hdx.html)'s WebRTC [redirection technologies](https://www.citrix.com/blogs/2019/01/15/hdx-a-webrtc-manifesto/), your application can use this new *beta* feature for improved audio quality in those environments.

- [Device.Options.enumerateDevices](https://twilio.github.io/twilio-voice.js/interfaces/voice.device.options.html#enumeratedevices)
- [Device.Options.getUserMedia](https://twilio.github.io/twilio-voice.js/interfaces/voice.device.options.html#getusermedia)
- [Device.Options.RTCPeerConnection](https://twilio.github.io/twilio-voice.js/interfaces/voice.device.options.html#rtcpeerconnection)
- [call.on('audio', handler(remoteAudio))](https://twilio.github.io/twilio-voice.js/classes/voice.call.html#audioevent)

2.4.0 (April 6, 2023)
===================

Changes
-------

- Updated the description of [Device.updateToken](https://twilio.github.io/twilio-voice.js/classes/voice.device.html#updatetoken) API. It is recommended to call this API after [Device.tokenWillExpireEvent](https://twilio.github.io/twilio-voice.js/classes/voice.device.html#tokenwillexpireevent) is emitted, and before or after a call to prevent a potential ~1s audio loss during the update process.

- Updated stats reporting to stop using deprecated `RTCIceCandidateStats` - `ip` and `deleted`.

Bug Fixes
---------

- Fixed an [issue](https://github.com/twilio/twilio-voice.js/issues/100) where a `TypeError` is thrown after rejecting a call then invoking `updateToken`.

- Fixed an issue (https://github.com/twilio/twilio-voice.js/issues/87, https://github.com/twilio/twilio-voice.js/issues/145) where the `PeerConnection` object is not properly disposed.

- Fixed an [issue](https://github.com/twilio/twilio-voice.js/issues/14) where `device.audio.disconnect`, `device.audio.incoming` and `device.audio.outgoing` do not have the correct type definitions.

- Fixed an [issue](https://github.com/twilio/twilio-voice.js/issues/126) where the internal `deviceinfochange` event is being emitted indefinitely, causing high cpu usage.

2.3.2 (February 27, 2023)
===================

Bug Fixes
---------

- Fixed an [issue](https://github.com/twilio/twilio-voice.js/issues/95) where a Twilio error is not returned when microphone access is blocked. Thank you @SiimMardus and @ostap0207 for your [contribution](https://github.com/twilio/twilio-voice.js/pull/143).

2.3.1 (February 3, 2023)
===================

Bug Fixes
---------

- Fixed an [issue](https://github.com/twilio/twilio-voice.js/issues/133) where incoming sound will not stop playing after the call is disconnected. Thank you @kamalbennani for your [contribution](https://github.com/twilio/twilio-voice.js/pull/134).

2.3.0 (January 23, 2023)
===================

Changes
-------

This release includes updated DNS names for [Twilio Edge Locations](https://www.twilio.com/docs/global-infrastructure/edge-locations). The Voice JS SDK uses these Edge Locations to connect to Twilio’s infrastructure via the parameter `Device.Options.edge`. The current usage of this parameter does not change as the SDK automatically maps the edge value to the new DNS names.

Additionally, you need to update your [Content Security Policies (CSP)](README.md#content-security-policy-csp) if you have it enabled for your application. You also need to update your network configuration such as firewalls, if necessary, to allow connections to the new [DNS names and IP addresses](https://www.twilio.com/docs/voice/sdks/network-connectivity-requirements).

2.2.0 (December 5, 2022)
===================

New Features
------------

### Call Message Events (Beta)

The SDK can now send and receive custom messages to and from Twilio's backend via the following new `Call` APIs.

- [sendMessage](https://twilio.github.io/twilio-voice.js/classes/voice.call.html#sendmessage)
- [messageReceivedEvent](https://twilio.github.io/twilio-voice.js/classes/voice.call.html#messagereceivedevent)
- [messageSentEvent](https://twilio.github.io/twilio-voice.js/classes/voice.call.html#messagesentevent)

Please visit this [page](https://www.twilio.com/docs/voice/sdks/call-message-events) for more details about this feature. Additionally, please see the following for more information on how to send and receive messages on the server.

- [UserDefinedMessage](https://www.twilio.com/docs/voice/api/userdefinedmessage-resource)
- [UserDefinedMessageSubscription](https://www.twilio.com/docs/voice/api/userdefinedmessagesubscription-resource)

**NOTE:** This feature should not be used with [PII](https://www.twilio.com/docs/glossary/what-is-personally-identifiable-information-pii).

**Example**

```js
const device = new Device(token, options);

const setupCallHandlers = call => {
  call.on('messageReceived', message => messageReceivedHandler(message));
  call.on('messageSent', message => messageSentHandler(message));
};

// For outgoing calls
const call = await device.connect();
setupCallHandlers(call);

// For incoming calls
device.on('incoming', call => setupCallHandlers(call));
await device.register();

// For sending a message
const eventSid = call.sendMessage({
  content: { foo: 'foo' },
  messageType: Call.MessageType.UserDefinedMessage,
});
```

2.1.2 (October 26, 2022)
========================

Bug Fixes
---------

- Fixed an issue where insights data stops getting published after calling `device.updateOptions`.

2.1.1 (February 18, 2022)
=========================

Bug Fixes
---------

- Ignoring a call will now properly stop the ringing sound
- NPM versioning has been fixed to specify >=12 rather than exactly 12
- Use DOMException instead of DOMError, which has been deprecated
- Removed npm util from the package, instead favoring native functions

2.1.0 (January 6, 2022)
=========================

New Features
------------

### Signaling Reconnection Support

The SDK now fully supports Call reconnection. Previously, the SDK only truly supported media reconnection -- if the
media connection was lost but the signaling websocket recovered (generally within 10-15 seconds), reconnecting
the Call was possible. However, if the websocket was lost, the Call was lost. Now, the SDK is able to reconnect
a Call even if the websocket is lost. This means that a Call can potentially be recovered up to 30 seconds or
in a network handover event, in which a user switches networks during a call.

When a call has encountered a network error and signaling reconnection has succeeded, the `Call` object will emit the
`reconnected` event.

```ts
const call = await device.connect(...);
call.on('reconnected', () => { ... });
```

There exists a limitation such that Signaling Reconnection and Edge Fallback are mutually exclusive. To opt-in to the Signaling Reconnection feature, a new option can be passed to the SDK: `maxCallSignalingTimeoutMs`. If this value is not present in the options object passed to the `Device` constructor, the default value will be `0`.

Using a value of `30000` as an example: while a `Call` exists, the `Device` will attempt to reconnect to the edge that the `Call` was established on for approximately 30 seconds. After the next failure to connect, the Device will use edge-fallback.

```ts
const token = ...;
const options = {
  ...,
  edge: ['ashburn', 'sydney'],
  maxCallSignalingTimeoutMs: 30000,
};
const device = new Device(token, options);

const call = device.connect(...);

// As an example, the device has connected to the `ashburn` edge.

call.on('accept', () => {
  // Starting here, the device will only attempt to connect to `ashburn` if a
  // network loss occurs.
  // If it cannot connect within `maxCallSignalingTimeoutMs` (in this case 30
  // seconds), then it will resort to Edge Fallback.
  // The first Edge Fallback attempt will be the next `edge`, in this case
  // `sydney`, as specified by the `edge` option passed to the `Device`.
});
```

In order to ensure automatic reconnection is possible at any time, we've also added `Device.Event.TokenWillExpire`,
which should prompt the application to obtain a new token and call `Device.updateToken()`.

### Device.Event.TokenWillExpire

By default, this new event will fire 10 seconds prior to the AccessToken's expiration, prompting the application
to provide a new token. This can be changed by setting `Device.Options.tokenRefreshMs` to something other than the
default of `10000` ms.

```ts
const device = new Device(token, {
  tokenRefreshMs: 30000,
});

device.on('tokenWillExpire', () => {
  return getTokenViaAjax().then(token => dev.updateToken(token));
});
```

### Twilio Regional Support

The Twilio Voice JS SDK now supports Twilio Regional. To use a home region, please specify the desired home region in the access token before passing the token to the Twilio `Device`. This home region parameter should be matched with the appropriate `edge` parameter when instantiating a Twilio `Device`. The home region determines the location of your Insights data, as opposed to the `edge` that your call connects to Twilio through.

If you are using the `twilio-node` helper library to mint access tokens within your backend, you can specify the `au1` home region like so:

```ts
const accessToken = new twilio.jwt.AccessToken(
  credentials.accountSid,
  credentials.apiKeySid,
  credentials.apiKeySecret, {
    identity,
    ttl,
    region: 'au1',
  },
);

const grant = new VoiceGrant({
  outgoingApplicationSid: credentials.twimlAppSid,
  incomingAllow: true,
});

accessToken.addGrant(grant);

const device = new Device(accessToken, {
  edge: 'sydney',
});
```

Note that the API Key and Secret and TwiML App above must be created within the `au1` region.

The current home region can be retrieved from the read-only string `Device.home`, which contains the currently
connected home region after a successful registration.

### Device.identity

After successfully registering, the Device will now have a read-only string, `Device.identity`, which exposes
the identity passed via token.

Fixes
-----

- Updated `ws` version to fix a potential security vulnerability.
- We now properly clean up all event listeners after `Device.destroy()`
- We now log a warning rather than an throwing an uncaught promise rejection when Insights
  fails to post an event.


2.0.1 (July 9, 2021)
====================

This patch increment was necessary because the 2.0.0 pilot artifact was erroneously published to npm. It is
now removed from npm so that it is not mistakenly used. The first npm artifact will be 2.0.1.


2.0.0 (July 7, 2021)
====================

## Migration from twilio-client.js 1.x
This product, Twilio's JavaScript Voice SDK, is the next version of Twilio's Javascript Client SDK. It is
now in GA and we recommend all customers migrate in order to continue receiving future feature additions.
For help on migrating from 1.x, see our [migration guide](https://www.twilio.com/docs/voice/client/migrating-to-js-voice-sdk-20).

**Note:**: These changes are cumulative with the 2.0.0-preview.1 changes below. If you are looking to
upgrade from twilio-client.js 1.x, see the 2.0.0-preview.1 section below for the full 2.0 changelog.

Fixes
-----

### Error updating `edge` parameter with `Device.updateOptions`

An error surrounding re-registration was fixed that occurred when updating the
`edge` option.

Breaking API Changes
--------------------

### Active call no longer accessible through the Device object.

`Device.activeCall` is no longer available. Instead, the application should keep
a reference to any call that is made using connect or accepted.

```ts
const token = '...';
const options = { ... };
const device = new Device(token, options);

await device.register();

const call = await device.connect();
```

2.0.0-preview.1 (Apr 30, 2021) - Pilot
======================================

Breaking API Changes
--------------------

### Device singleton behavior removed
Device must now be instantiated before it can be used. Calling `Device.setup()` will no longer
work; instead, a new `Device` must be instantiated via `new Device(token, options?)`.

### Connection renamed to Call
As Connection is an overloaded and ambiguous term, the class has been renamed Call to better
indicate what the object represents and be more consistent with Mobile SDKs and our REST APIs.

### Signaling connection now lazy loaded
`Device.setup()` has been removed, and `new Device(...)` will not automatically begin
connecting to signaling. There is no need to listen for `Device.on('ready')`. Instead,
the signaling connection will automatically be acquired in one of two scenarios:

1. The application calls `Device.connect()`, creating an outbound Call. In this case,
the state of the signaling connection will be represented in the Call.
2. The application calls `Device.register()`, which will register the SDK to listen
for incoming calls at the identity specified in the AccessToken.

#### Note on token expiration
As long as outgoing calls are expected to be made, or incoming calls are expected to be received,
the token supplied to `Device` should be fresh and not expired. This can be done by setting a
timer in the application to call `updateToken` with the new token shortly before the prior
token expires. This is important, because signaling connection is lazy loaded and will fail if
the token is not valid at the time of creation.

Example:
```ts
const TTL = 600000; // Assuming our endpoint issues tokens for 600 seconds (10 minutes)
const REFRESH_TIMER = TTL - 30000; // We update our token 30 seconds before expiration;
const interval = setInterval(async () => {
  const newToken = await getNewTokenViaAjax();
  device.updateToken(newToken);
}, REFRESH_TIMER);
```

### Device states changed

The Device states have changed. The states were: `[Ready, Busy, Offline]`. These
have been changed to more accurately and clearly represent the states of the
Device. There are two changes to Device state:
1. The states themselves have changed to `[Registered, Registering, Unregistered, Destroyed]`. This
removes the idea of "Busy" from the state, as technically the Device can have an active
Call whether it is registered or not, depending on the use case. The Device will always
starty as `Unregistered`. In this state, it can still make outbound Calls. Once `Device.register()`
has been called, this state will change to `Registering` and finally `Registered`. If
`Device.unregister()` is called the state will revert to `Unregistered`. If the signaling
connection is lost, the state will transition to `Registering` or `Unregistered' depending
on whether or not the connection can be re-established.

The `destroyed` state represents a `Device` that has been "destroyed" by calling
`Device.destroy`. The device should be considered unusable at this point and a
new one should be constructed for further use.

2. The busy state has been moved to a boolean, `Device.isBusy`. This is a very basic
shortcut for the logic `return !!device.activeConnection`.

### Device events changed

The events emitted by the `Device` are represented by the `Device.EventName`
enum and represent the new Device states:

```ts
export enum EventName {
  Destroyed = 'destroyed',
  Error = 'error',
  Incoming = 'incoming',
  Unregistered = 'unregistered',
  Registering = 'registering',
  Registered = 'registered',
}
```

Note that `unregistered`, `registering`, and `registered` have replaced
`offline` and `ready`. Although frequently used to represent connected or disconnected,
`ready` and `offline` actually were meant to represent `registered` and `unregistered`,
which was quite ambiguous and a primary reason for the change.

When the device is destroyed using `Device.destroy`, a `"destroyed"` event will
be emitted.

### Device usage changes

The construction signature and usage of `Device` has changed. These are the new API signatures:

```ts
/**
 * Create a new Device. This is synchronous and will not open a signaling socket immediately.
 */
new Device(token: string, options?: Device.Options): Device;

/**
 * Promise resolves when the Device has successfully registered.
 * Replaces Device.registerPresence()
 * Can reject if the Device is unusable, i.e. "destroyed".
 */
async Device.register(): Promise<void>;
/**
 * Promise resolves when the Device has successfully unregistered.
 * Replaces Device.unregisterPresence()
 * Can reject if the Device is unusable, i.e. "destroyed".
 */
async Device.unregister(): Promise<void>;
/**
 * Promise resolves when signaling is established and a Call has been created.
 * Can reject if the Device is unusable, i.e. "destroyed".
 */
async Device.connect(options?: Device.ConnectOptions): Promise<Call>;
```

#### Listening for incoming calls:
```ts
const device = new Device(token, { edge: 'ashburn' });

device.on(Device.EventName.Incoming, call => { /* use `call` here */ });
await device.register();
```

#### Making an outgoing call:
```ts
const device = new Device(token, { edge: 'ashburn' });
const call = await device.connect({ To: 'alice' });
```

### Device#CallOptions and Call#AcceptOptions standardized
The arguments for `Device.connect()` and `Call.accept()` have been standardized
to the following options objects:

```ts
interface Call.AcceptOptions {
  /**
   * An RTCConfiguration to pass to the RTCPeerConnection constructor.
   */
  rtcConfiguration?: RTCConfiguration;

  /**
   * MediaStreamConstraints to pass to getUserMedia when making or accepting a Call.
   */
  rtcConstraints?: MediaStreamConstraints;
}
```

```ts
interface Device.ConnectOptions extends Call.AcceptOptions {
 /**
  * A flat object containing key:value pairs to be sent to the TwiML app.
  */
  params?: Record<string, string>;
}
```

Note that these now take a [MediaStreamConstraints](https://developer.mozilla.org/en-US/docs/Web/API/MediaStreamConstraints) rather than just the audio constraints. For example:
```ts
device.connect({ To: 'client:alice' }, { deviceId: 'default' });
```

might be re-written as:
```ts
device.connect({
  params: { To: 'client:alice' },
  rtcConstraints: { audio: { deviceId: 'default' } },
});
```

### Moved to new Error format
For backward compatibility, the new error format was attached to the old format under `error.twilioError`:
```ts
class oldError extends Error {
  //...
  code: number;
  message: string;
  twilioError: TwilioError;
}
```

The new Error format is:
```ts
class TwilioError extends Error {
  /**
   * A list of possible causes for the Error.
   */
  causes: string[];

  /**
   * The numerical code associated with this Error.
   */
  code: number;

  /**
   * A description of what the Error means.
   */
  description: string;

  /**
   * An explanation of when the Error may be observed.
   */
  explanation: string;

  /**
   * Any further information discovered and passed along at run-time.
   */
  message: string;

  /**
   * The name of this Error.
   */
  name: string;

  /**
   * The original Error received from the external system, if any.
   */
  originalError?: Error;

  /**
   * A list of potential solutions for the Error.
   */
  solutions: string[];
}
```

#### Affected Error Codes
With the transition, the following error codes have changed:
- 31003 -> 53405 | When ICE connection fails
- 31201 -> 31402 | When getting user media fails
- 31208 -> 31401 | When user denies access to user media
- 31901 -> 53000 | When websocket times out in preflight

New Features
------------

### Device Options

Previously, `Device.setup()` could only be used the set options once. Now, we've added
`Device.updateOptions(options: Device.Options)` which will allow changing
the Device options without instantiating a new Device. Note that the `edge` cannot be changed
during an active Call.

Example usage:

```ts
const options = { edge: 'ashburn' };
const device = new Device(token, options);

// Later...

device.updateOptions({ allowIncomingWhileBusy: true });
```

The resulting (non-default) options would now be:
```ts
{
  allowIncomingWhileBusy: true,
  edge: 'ashburn',
}
```

This function will throw with an `InvalidStateError` if the Device has been
destroyed beforehand.

### LogLevel Module

The SDK now uses the [`loglevel`](https://github.com/pimterry/loglevel) module. This exposes
several new features for the SDK, including the ability to intercept log messages with custom
handlers and the ability to set logging levels after instantiating a `Device`. To get an instance
of the `loglevel` `Logger` class used internally by the SDK:

```ts
import { Logger } from '@twilio/voice-sdk';
...
Logger.setLogLevel('DEBUG');
```

Please see the original [`loglevel`](https://github.com/pimterry/loglevel) project for more
documentation on usage.


Deprecations
------------

### Connection Deprecations

- Removed `Connection.mediaStream`. To access the MediaStreams, use `Connection.getRemoteStream()` and `Connection.getLocalStream()`
- Removed `Connection.message` in favor of the newer `Connection.customParameters`. Where `.message` was an Object, `.customParameters` is a `Map`.
- Removed the following private members from the public interface:
   - `Connection.options`
   - `Connection.pstream`
   - `Connection.sendHangup`
- Fixed `Connection.on('cancel')` logic so that we no longer emit `cancel` in response to `Connection.ignore()`.

### Device Option Deprecations

Some deprecated `Device` options have been removed. This includes:

* `enableIceRestart`
* `enableRingingState`
* `fakeLocalDtmf`

The above three removed options are now assumed `true`. The new `Device.Options` interface is now:

```ts
export interface Options {
  allowIncomingWhileBusy?: boolean;
  appName?: string;
  appVersion?: string;
  audioConstraints?: MediaTrackConstraints | boolean;
  closeProtection?: boolean | string;
  codecPreferences?: Connection.Codec[];
  disableAudioContextSounds?: boolean;
  dscp?: boolean;
  edge?: string[] | string;
  forceAggressiveIceNomination?: boolean;
  maxAverageBitrate?: number;
  rtcConfiguration?: RTCConfiguration;
  sounds?: Partial<Record<Device.SoundName, string>>;
}
```

Fixes
-----

### MOS Calculation Formula

The formula used to calculate the mean-opinion score (MOS) has been fixed for
extreme network conditions. These fixes will not affect scores for nominal
network conditions.
