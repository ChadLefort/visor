import Foundation
import Testing

@testable import VisorKit

@Test func filesOpenInTheViewerTheirTypeTakes() {
  #expect(MediaKind(name: "porch.JPG") == .image)
  #expect(MediaKind(name: "clip.mov") == .video)
  #expect(MediaKind(name: "memo.m4a") == .audio)
  #expect(MediaKind(name: "Q3 (final).pdf") == .document)
  #expect(MediaKind(name: "README") == .document)
}

@Test func aClipsLengthReadsAsAPlayerWritesIt() {
  #expect(MediaKind.clock(0) == "0:00")
  #expect(MediaKind.clock(7.4) == "0:07")
  #expect(MediaKind.clock(59.6) == "1:00")
  #expect(MediaKind.clock(750) == "12:30")
  #expect(MediaKind.clock(3723) == "1:02:03")
  #expect(MediaKind.clock(-3) == "0:00")
  #expect(MediaKind.clock(.nan) == "0:00")
}

private struct LocalImageCase: Decodable {
  let name: String
  let src: String
  let path: String?
}

@Test func onlyPicturesOnThisMachineLoadAsOnTheWeb() throws {
  let cases = try sharedFixture("packages/shared/src/images/local-images.fixtures.json", as: [LocalImageCase].self)

  try #require(!cases.isEmpty)

  for item in cases { #expect(LocalImage.path(item.src) == item.path, "\(item.name)") }
}

@Test func aPictureOnThisMachineLoadsThroughVisor() {
  #expect(LocalImage.source("/tmp/front door+1.png") == "/api/local-image?path=%2Ftmp%2Ffront%20door%2B1.png")
  #expect(LocalImage.source("https://example.com/a.png") == nil)
}

@Test func readsAVoiceNoteAndItsWords() {
  let note = VoiceNote("🎙️ I ran the numbers.\n\n<!-- voice:0123456789abcdef0123456789abcdef -->")

  #expect(note?.clip == "0123456789abcdef0123456789abcdef")
  #expect(note?.words == "I ran the numbers.")
  #expect(VoiceNote("Just words") == nil)
}

@Test func squeezesAWaveformIntoBarsTheLoudestFull() {
  let clip = VoiceClip(id: "a", seconds: 8, waveform: Data([0, 10, 20, 40]).base64EncodedString())

  #expect(clip.bars(2) == [0.25, 1])
  #expect(clip.bars(4).first == 0.12)
}
