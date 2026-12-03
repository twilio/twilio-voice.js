'use strict';

var util = require('../util.js');

// @ts-nocheck
var ptToFixedBitrateAudioCodecName = {
    0: 'PCMU',
    8: 'PCMA',
};
var defaultOpusId = 111;
var BITRATE_MAX = 510000;
var BITRATE_MIN = 6000;
function getPreferredCodecInfo(sdp) {
    // The m= line sets the order. Some layers keep munged SDP verbatim, so the rtpmap order can differ.
    var _a = /^m=audio \S+ \S+ (\d+)/m.exec(sdp) || [null, ''], codecId = _a[1];
    var _b = new RegExp("a=rtpmap:".concat(codecId, " (\\S+)"), 'm').exec(sdp) || [null, ''], codecName = _b[1];
    var regex = new RegExp("a=fmtp:".concat(codecId, " (\\S+)"), 'm');
    var _c = regex.exec(sdp) || [null, ''], codecParams = _c[1];
    return { codecName: codecName, codecParams: codecParams };
}
function setIceAggressiveNomination(sdp) {
    // This only works on Chrome. We don't want any side effects on other browsers
    // https://bugs.chromium.org/p/chromium/issues/detail?id=1024096
    // https://issues.corp.twilio.com/browse/CLIENT-6911
    if (!util.isChrome(window, window.navigator)) {
        return sdp;
    }
    return sdp.split('\n')
        .filter(function (line) { return line.indexOf('a=ice-lite') === -1; })
        .join('\n');
}
function setMaxAverageBitrate(sdp, maxAverageBitrate) {
    if (typeof maxAverageBitrate !== 'number'
        || maxAverageBitrate < BITRATE_MIN
        || maxAverageBitrate > BITRATE_MAX) {
        return sdp;
    }
    var matches = /a=rtpmap:(\d+) opus/m.exec(sdp);
    var opusId = matches && matches.length ? matches[1] : defaultOpusId;
    var regex = new RegExp("a=fmtp:".concat(opusId));
    var lines = sdp.split('\n').map(function (line) { return regex.test(line)
        ? line.replace(/(\r?)$/, ";maxaveragebitrate=".concat(maxAverageBitrate, "$1"))
        : line; });
    return lines.join('\n');
}
/**
 * Return a new SDP string with the re-ordered codec preferences.
 * @param {string} sdp
 * @param {Array<AudioCodec>} preferredCodecs - If empty, the existing order
 *   of audio codecs is preserved
 * @returns {string} Updated SDP string
 */
function setCodecPreferences(sdp, preferredCodecs) {
    var mediaSections = getMediaSections(sdp);
    var session = sdp.split('\r\nm=')[0];
    return [session].concat(mediaSections.map(function (section) {
        // Codec preferences should not be applied to m=application sections.
        if (!/^m=(audio|video)/.test(section)) {
            return section;
        }
        var kind = section.match(/^m=(audio|video)/)[1];
        var codecMap = createCodecMapForMediaSection(section);
        var payloadTypes = getReorderedPayloadTypes(codecMap, preferredCodecs);
        var newSection = setPayloadTypesInMediaSection(payloadTypes, section);
        var pcmaPayloadTypes = codecMap.get('pcma') || [];
        var pcmuPayloadTypes = codecMap.get('pcmu') || [];
        var fixedBitratePayloadTypes = kind === 'audio'
            ? new Set(pcmaPayloadTypes.concat(pcmuPayloadTypes))
            : new Set();
        return fixedBitratePayloadTypes.has(payloadTypes[0])
            ? newSection.replace(/\r\nb=(AS|TIAS):([0-9]+)/g, '')
            : newSection;
    })).join('\r\n');
}
/**
 * Get the m= sections of a particular kind and direction from an sdp.
 * @param {string} sdp - SDP string
 * @param {string} [kind] - Pattern for matching kind
 * @param {string} [direction] - Pattern for matching direction
 * @returns {Array<string>} mediaSections
 */
function getMediaSections(sdp, kind, direction) {
    return sdp.replace(/\r\n\r\n$/, '\r\n').split('\r\nm=').slice(1).map(function (mediaSection) { return "m=".concat(mediaSection); }).filter(function (mediaSection) {
        var kindPattern = new RegExp("m=".concat('.*'), 'gm');
        var directionPattern = new RegExp("a=".concat('.*'), 'gm');
        return kindPattern.test(mediaSection) && directionPattern.test(mediaSection);
    });
}
/**
 * Create a Codec Map for the given m= section.
 * @param {string} section - The given m= section
 * @returns {Map<Codec, Array<PT>>}
 */
function createCodecMapForMediaSection(section) {
    return Array.from(createPtToCodecName(section)).reduce(function (codecMap, pair) {
        var pt = pair[0];
        var codecName = pair[1];
        var pts = codecMap.get(codecName) || [];
        return codecMap.set(codecName, pts.concat(pt));
    }, new Map());
}
/**
 * Create the reordered Codec Payload Types based on the preferred Codec Names.
 * @param {Map<Codec, Array<PT>>} codecMap - Codec Map
 * @param {Array<Codec>} preferredCodecs - Preferred Codec Names
 * @returns {Array<PT>} Reordered Payload Types
 */
function getReorderedPayloadTypes(codecMap, preferredCodecs) {
    preferredCodecs = preferredCodecs.map(function (codecName) { return codecName.toLowerCase(); });
    var preferredPayloadTypes = util.flatMap(preferredCodecs, function (codecName) { return codecMap.get(codecName) || []; });
    var remainingCodecs = util.difference(Array.from(codecMap.keys()), preferredCodecs);
    var remainingPayloadTypes = util.flatMap(remainingCodecs, function (codecName) { return codecMap.get(codecName); });
    return preferredPayloadTypes.concat(remainingPayloadTypes);
}
/**
 * Set the given Codec Payload Types in the first line of the given m= section.
 * @param {Array<PT>} payloadTypes - Payload Types
 * @param {string} section - Given m= section
 * @returns {string} - Updated m= section
 */
function setPayloadTypesInMediaSection(payloadTypes, section) {
    var lines = section.split('\r\n');
    var mLine = lines[0];
    var otherLines = lines.slice(1);
    mLine = mLine.replace(/([0-9]+\s?)+$/, payloadTypes.join(' '));
    return [mLine].concat(otherLines).join('\r\n');
}
/**
 * Create a Map from PTs to codec names for the given m= section.
 * @param {string} mediaSection - The given m= section.
 * @returns {Map<PT, Codec>} ptToCodecName
 */
function createPtToCodecName(mediaSection) {
    return getPayloadTypesInMediaSection(mediaSection).reduce(function (ptToCodecName, pt) {
        var rtpmapPattern = new RegExp("a=rtpmap:".concat(pt, " ([^/]+)"));
        var matches = mediaSection.match(rtpmapPattern);
        var codecName = matches
            ? matches[1].toLowerCase()
            : ptToFixedBitrateAudioCodecName[pt]
                ? ptToFixedBitrateAudioCodecName[pt].toLowerCase()
                : '';
        return ptToCodecName.set(pt, codecName);
    }, new Map());
}
/**
 * Get the Codec Payload Types present in the first line of the given m= section
 * @param {string} section - The m= section
 * @returns {Array<PT>} Payload Types
 */
function getPayloadTypesInMediaSection(section) {
    var mLine = section.split('\r\n')[0];
    // In "m=<kind> <port> <proto> <payload_type_1> <payload_type_2> ... <payload_type_n>",
    // the regex matches <port> and the PayloadTypes.
    var matches = mLine.match(/([0-9]+)/g);
    // This should not happen, but in case there are no PayloadTypes in
    // the m= line, return an empty array.
    if (!matches) {
        return [];
    }
    // Since only the PayloadTypes are needed, we discard the <port>.
    return matches.slice(1).map(function (match) { return parseInt(match, 10); });
}

exports.getPreferredCodecInfo = getPreferredCodecInfo;
exports.setCodecPreferences = setCodecPreferences;
exports.setIceAggressiveNomination = setIceAggressiveNomination;
exports.setMaxAverageBitrate = setMaxAverageBitrate;
//# sourceMappingURL=data:application/json;charset=utf-8;base64,eyJ2ZXJzaW9uIjozLCJmaWxlIjoic2RwLmpzIiwic291cmNlcyI6WyIuLi8uLi8uLi9saWIvdHdpbGlvL3J0Yy9zZHAudHMiXSwic291cmNlc0NvbnRlbnQiOltudWxsXSwibmFtZXMiOlsidXRpbC5pc0Nocm9tZSIsInV0aWwuZmxhdE1hcCIsInV0aWwuZGlmZmVyZW5jZSJdLCJtYXBwaW5ncyI6Ijs7OztBQUFBO0FBR0EsSUFBTSw4QkFBOEIsR0FBRztBQUNyQyxJQUFBLENBQUMsRUFBRSxNQUFNO0FBQ1QsSUFBQSxDQUFDLEVBQUUsTUFBTTtDQUNWO0FBRUQsSUFBTSxhQUFhLEdBQUcsR0FBRztBQUN6QixJQUFNLFdBQVcsR0FBRyxNQUFNO0FBQzFCLElBQU0sV0FBVyxHQUFHLElBQUk7QUFFeEIsU0FBUyxxQkFBcUIsQ0FBQyxHQUFHLEVBQUE7O0FBRTFCLElBQUEsSUFBQSxLQUFjLHlCQUF5QixDQUFDLElBQUksQ0FBQyxHQUFHLENBQUMsSUFBSSxDQUFDLElBQUksRUFBRSxFQUFFLENBQUMsRUFBNUQsT0FBTyxRQUFxRDtJQUMvRCxJQUFBLEVBQUEsR0FBZ0IsSUFBSSxNQUFNLENBQUMsV0FBQSxDQUFBLE1BQUEsQ0FBWSxPQUFPLEVBQUEsU0FBQSxDQUFTLEVBQUUsR0FBRyxDQUFDLENBQUMsSUFBSSxDQUFDLEdBQUcsQ0FBQyxJQUFJLENBQUMsSUFBSSxFQUFFLEVBQUUsQ0FBQyxFQUFsRixTQUFTLEdBQUEsRUFBQSxDQUFBLENBQUEsQ0FBeUU7SUFDM0YsSUFBTSxLQUFLLEdBQUcsSUFBSSxNQUFNLENBQUMsU0FBQSxDQUFBLE1BQUEsQ0FBVSxPQUFPLEVBQUEsU0FBQSxDQUFTLEVBQUUsR0FBRyxDQUFDO0FBQ25ELElBQUEsSUFBQSxLQUFrQixLQUFLLENBQUMsSUFBSSxDQUFDLEdBQUcsQ0FBQyxJQUFJLENBQUMsSUFBSSxFQUFFLEVBQUUsQ0FBQyxFQUE1QyxXQUFXLFFBQWlDO0FBQ3JELElBQUEsT0FBTyxFQUFFLFNBQVMsRUFBQSxTQUFBLEVBQUUsV0FBVyxFQUFBLFdBQUEsRUFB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
