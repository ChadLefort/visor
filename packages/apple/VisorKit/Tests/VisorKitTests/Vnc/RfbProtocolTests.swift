import Foundation
import Testing

@testable import VisorKit

@Suite("RFB 003.008 protocol and framebuffer")
struct RfbProtocolTests {
  @Test("Parses valid RFB 003.008 server greeting and rejects older or malformed versions")
  func serverVersionParsing() throws {
    let parsed = try RfbProtocol.parseServerVersion(Data("RFB 003.008\n".utf8))
    #expect(parsed.major == 3)
    #expect(parsed.minor == 8)

    #expect(throws: RfbError.unsupportedVersion(major: 3, minor: 3)) {
      _ = try RfbProtocol.parseServerVersion(Data("RFB 003.003\n".utf8))
    }

    #expect(throws: RfbError.invalidVersion("HTTP/1.1 200")) {
      _ = try RfbProtocol.parseServerVersion(Data("HTTP/1.1 200".utf8))
    }
  }

  @Test("Decodes ServerInit with width, height, pixel format, and desktop name")
  func serverInitDecoding() throws {
    var data = Data()
    data.append(contentsOf: [0x05, 0x00, 0x03, 0x20])
    data.append(RfbPixelFormat.bgra32.encoded)
    let name = Data("devvm-desktop".utf8)
    data.append(contentsOf: [0x00, 0x00, 0x00, UInt8(name.count)])
    data.append(name)

    let partial = try RfbProtocol.parseServerInit(data.prefix(20))
    #expect(partial == nil)

    let parsed = try #require(try RfbProtocol.parseServerInit(data))
    #expect(parsed.consumed == data.count)
    #expect(parsed.serverInit.width == 1280)
    #expect(parsed.serverInit.height == 800)
    #expect(parsed.serverInit.pixelFormat == .bgra32)
    #expect(parsed.serverInit.name == "devvm-desktop")
  }

  @Test("Encodes client messages with big-endian wire layout")
  func clientMessageEncoding() {
    let pixelFormat = RfbProtocol.encodeSetPixelFormat(.bgra32)
    #expect(pixelFormat.count == 20)
    #expect(Array(pixelFormat.prefix(4)) == [0, 0, 0, 0])
    #expect(pixelFormat[4] == 32)
    #expect(pixelFormat[5] == 24)
    #expect(pixelFormat[6] == 0)
    #expect(pixelFormat[7] == 1)
    #expect(pixelFormat[14] == 16)
    #expect(pixelFormat[15] == 8)
    #expect(pixelFormat[16] == 0)

    let encodings = RfbProtocol.encodeSetEncodings([.copyRect, .raw, .desktopSize])
    #expect(encodings == Data([2, 0, 0, 3, 0, 0, 0, 1, 0, 0, 0, 0, 0xFF, 0xFF, 0xFF, 0x21]))

    let updateReq = RfbProtocol.encodeFramebufferUpdateRequest(
      incremental: true, x: 10, y: 20, width: 640, height: 480)
    #expect(updateReq == Data([3, 1, 0, 10, 0, 20, 0x02, 0x80, 0x01, 0xE0]))

    let key = RfbProtocol.encodeKeyEvent(down: true, keysym: 0xFF0D)
    #expect(key == Data([4, 1, 0, 0, 0, 0, 0xFF, 0x0D]))

    let pointer = RfbProtocol.encodePointerEvent(buttons: 0x01, x: 300, y: 400)
    #expect(pointer == Data([5, 1, 0x01, 0x2C, 0x01, 0x90]))
  }

  @Test("Parses streaming FramebufferUpdate with Raw, CopyRect, and DesktopSize rectangles")
  func parsesFramebufferUpdateAndPartialReads() throws {
    var payload = Data()
    payload.append(contentsOf: [0, 0, 0, 3])

    payload.append(contentsOf: [0, 1, 0, 2, 0, 2, 0, 1, 0, 0, 0, 0])
    let rawBytes = Data([0x10, 0x20, 0x30, 0xFF, 0x40, 0x50, 0x60, 0xFF])
    payload.append(rawBytes)

    payload.append(contentsOf: [0, 3, 0, 2, 0, 2, 0, 1, 0, 0, 0, 1, 0, 1, 0, 2])

    payload.append(contentsOf: [0, 0, 0, 0, 0x03, 0x20, 0x02, 0x58, 0xFF, 0xFF, 0xFF, 0x21])

    for cut in 1..<payload.count {
      let incomplete = try RfbProtocol.parseServerMessage(from: payload.prefix(cut))
      #expect(incomplete == nil)
    }

    let parsed = try #require(try RfbProtocol.parseServerMessage(from: payload))
    #expect(parsed.consumed == payload.count)
    #expect(
      parsed.message
        == .framebufferUpdate([
          .raw(RfbRect(x: 1, y: 2, width: 2, height: 1), rawBytes),
          .copyRect(RfbRect(x: 3, y: 2, width: 2, height: 1), srcX: 1, srcY: 2),
          .desktopSize(width: 800, height: 600),
        ]))
  }

  @Test("Parses Bell, SetColourMapEntries, and ServerCutText messages")
  func parsesAuxiliaryServerMessages() throws {
    let bell = try #require(try RfbProtocol.parseServerMessage(from: Data([2])))
    #expect(bell.message == .bell)
    #expect(bell.consumed == 1)

    let colourMap = Data([1, 0, 0, 0, 0, 1, 0, 1, 0, 2, 0, 3])
    let parsedMap = try #require(try RfbProtocol.parseServerMessage(from: colourMap))
    #expect(parsedMap.message == .setColourMapEntries)
    #expect(parsedMap.consumed == colourMap.count)

    let cut = Data([3, 0, 0, 0, 0, 0, 0, 5]) + Data("hello".utf8)
    let parsedCut = try #require(try RfbProtocol.parseServerMessage(from: cut))
    #expect(parsedCut.message == .serverCutText)
    #expect(parsedCut.consumed == cut.count)
  }

  @Test("Refuses clipboard text that never ends instead of waiting for it")
  func refusesLongClipboard() {
    #expect(throws: RfbError.clipboardTooLong) {
      try RfbProtocol.parseServerMessage(from: Data([3, 0, 0, 0, 0xff, 0xff, 0xff, 0xff]))
    }
  }

  @Test("Applies Raw and overlapping CopyRect updates to VncFramebuffer")
  func framebufferRawAndOverlappingCopyRect() {
    var fb = VncFramebuffer(width: 4, height: 3)

    let row0 = Data([
      1, 2, 3, 255,
      4, 5, 6, 255,
      7, 8, 9, 255,
      10, 11, 12, 255,
    ])
    let damaged1 = fb.apply([.raw(RfbRect(x: 0, y: 0, width: 4, height: 1), row0)])
    #expect(damaged1 == [RfbRect(x: 0, y: 0, width: 4, height: 1)])

    let damaged2 = fb.apply([.copyRect(RfbRect(x: 0, y: 1, width: 4, height: 2), srcX: 0, srcY: 0)])
    #expect(damaged2 == [RfbRect(x: 0, y: 1, width: 4, height: 2)])

    let row1Start = 4 * 4
    #expect(Array(fb.pixels[row1Start..<(row1Start + 16)]) == Array(row0))

    _ = fb.apply([.copyRect(RfbRect(x: 1, y: 0, width: 2, height: 1), srcX: 0, srcY: 0)])
    #expect(Array(fb.pixels[4..<12]) == [1, 2, 3, 255, 4, 5, 6, 255])
  }

  @Test("Decodes Vm with desktop flag and defaults to false when omitted")
  func vmDesktopDecoding() throws {
    let withDesktop = Data(
      """
      {"name":"vm1","folder":"/tmp/vm1","running":true,"clone":false,"network":"allowlist","image":"ubuntu","desktop":true}
      """.utf8)
    let decoded = try JSONDecoder().decode(Vm.self, from: withDesktop)
    #expect(decoded.desktop == true)

    let withoutDesktop = Data(
      """
      {"name":"vm2","folder":"/tmp/vm2","running":false,"clone":false,"network":"none","image":"debian"}
      """.utf8)
    let fallback = try JSONDecoder().decode(Vm.self, from: withoutDesktop)
    #expect(fallback.desktop == false)
  }
}
