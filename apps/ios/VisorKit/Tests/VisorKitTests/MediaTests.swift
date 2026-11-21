import Foundation
import Testing

@testable import VisorKit

@Test func theBundledContractLoads() {
  #expect(!Contract.shared.tools.isEmpty)
  #expect(!Contract.shared.themes.isEmpty)
  #expect(Contract.shared.media["video"]?.contains("mp4") == true)
}

@Test func filesOpenInTheViewerTheirTypeTakes() {
  #expect(MediaKind(name: "porch.JPG") == .image)
  #expect(MediaKind(name: "clip.mov") == .video)
  #expect(MediaKind(name: "memo.m4a") == .audio)
  #expect(MediaKind(name: "Q3 (final).pdf") == .document)
  #expect(MediaKind(name: "README") == .document)
}

@Test func onlyPicturesOnThisMachineLoad() {
  #expect(LocalImage.source("/tmp/front door+1.png") == "/api/local-image?path=%2Ftmp%2Ffront%20door%2B1.png")
  #expect(LocalImage.source("file:///tmp/a%20b.jpg") == "/api/local-image?path=%2Ftmp%2Fa%20b.jpg")
  #expect(LocalImage.source("https://example.com/a.png") == nil)
  #expect(LocalImage.source("//example.com/a.png") == nil)
  #expect(LocalImage.source("/tmp/notes.txt") == nil)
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
