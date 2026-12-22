import Foundation
import Testing

@testable import VisorKit

struct DeviceVideoTests {
  // oxlint-disable-next-line visor/comments -- fixture bytes were generated with ffmpeg
  // One 64 by 48 baseline frame from ffmpeg: its SPS, PPS and IDR slice.
  private static let sps = hex("6742c00adc47b011000003000100000300320f122780")
  private static let pps = hex("68ce0f2c80")
  private static let slice = hex("65888404bc4628000a8bc7000128d8e0002fad2727275d75d75d75d780")

  private static func hex(_ text: String) -> Data {
    Data(
      stride(from: 0, to: text.count, by: 2).map { offset in
        let start = text.index(text.startIndex, offsetBy: offset)

        return UInt8(text[start..<text.index(start, offsetBy: 2)], radix: 16) ?? 0
      })
  }

  private static func shown(_ outputs: [DeviceVideo.Output]) -> (size: CGSize?, frames: Int) {
    var size: CGSize?
    var frames = 0

    for output in outputs {
      switch output {
      case .size(let read): size = read
      case .frame: frames += 1
      case .seed: break
      }
    }

    return (size, frames)
  }

  @Test func showsAnEmulatorFrame() {
    var video = DeviceVideo(platform: .android)
    let start = Data([0, 0, 0, 1])
    let read = Self.shown(video.read(start + Self.sps + start + Self.pps + start + Self.slice))

    #expect(read.size == CGSize(width: 64, height: 48))
    #expect(read.frames == 1)
  }

  @Test func showsASimulatorFrame() {
    var video = DeviceVideo(platform: .ios)
    var avcC = Data([1, 0x42, 0xc0, 0x0a, 0xff, 0xe1, 0, UInt8(Self.sps.count)]) + Self.sps

    avcC += Data([1, 0, UInt8(Self.pps.count)]) + Self.pps

    let described = Self.shown(video.read(Data([1]) + avcC))
    let framed = Self.shown(video.read(Data([2, 0, 0, 0, UInt8(Self.slice.count)]) + Self.slice))

    #expect(described.size == CGSize(width: 64, height: 48))
    #expect(framed.frames == 1)
  }

  @Test func showsAnEmulatorFrameWithThreeByteStartCodes() {
    var video = DeviceVideo(platform: .android)
    let start = Data([0, 0, 1])
    let read = Self.shown(video.read(start + Self.sps + start + Self.pps + start + Self.slice))

    #expect(read.size == CGSize(width: 64, height: 48))
    #expect(read.frames == 1)
  }

  @Test func waitsForParameterSetsBeforeFrames() {
    var video = DeviceVideo(platform: .android)

    #expect(video.read(Data([0, 0, 0, 1, 0x65, 0x88, 0x84])).isEmpty)
  }

  @Test func ignoresUnknownSimulatorRecords() {
    var video = DeviceVideo(platform: .ios)

    #expect(video.read(Data([9, 1, 2, 3])).isEmpty)
    #expect(video.read(Data()).isEmpty)
  }

  @Test func encodesInputAsTheServerReadsIt() throws {
    let encoded = try JSONEncoder().encode([
      DeviceInput.touch(.move, x: 1.5, y: 0.25), .key(.down, code: "KeyA", key: "a"), .button(.appSwitcher), .rotate,
    ])
    let read = try #require(try JSONSerialization.jsonObject(with: encoded) as? [[String: Any]])

    #expect(read[0]["type"] as? String == "touch")
    #expect(read[0]["x"] as? Double == 1)
    #expect(read[1]["code"] as? String == "KeyA")
    #expect(read[2]["button"] as? String == "app-switcher")
    #expect(read[3]["type"] as? String == "rotate")
  }
}
