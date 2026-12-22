import CryptoKit
import Foundation
import Testing

@testable import VisorKit

struct ExtensionFolderTests {
  private struct Broken: Error {}

  private let support: URL

  init() throws {
    support = try FileManager.default.url(
      for: .itemReplacementDirectory, in: .userDomainMask, appropriateFor: .temporaryDirectory, create: true)
  }

  private static func release(_ download: Data) -> ChromiumExtension {
    ChromiumExtension(
      id: .ublock, name: "Fixture", summary: "", version: "1", licence: "MIT", onByDefault: true,
      address: "https://example.test/a.zip",
      sha256: SHA256.hash(data: download).map { String(format: "%02x", $0) }.joined())
  }

  private static func unpack(_ archive: URL, into folder: URL) throws {
    try FileManager.default.copyItem(at: archive, to: folder.appending(path: "manifest.json"))
  }

  @Test func refusesADownloadThatIsNotTheRelease() {
    let item = Self.release(Data("PK one".utf8))

    #expect(throws: ChromiumExtension.Damage.checksum) { try item.archive(from: Data("PK two".utf8)) }
  }

  @Test func findsTheZipBehindASignature() throws {
    let zip = Data("PK zip".utf8)
    let crx = Data("Cr24".utf8) + Data([3, 0, 0, 0, 5, 0, 0, 0]) + Data("SIGNS".utf8) + zip
    let cut = crx.dropLast(zip.count)

    #expect(try Self.release(zip).archive(from: zip) == zip)
    #expect(try Self.release(crx).archive(from: crx) == zip)
    #expect(throws: ChromiumExtension.Damage.archive) { try Self.release(cut).archive(from: cut) }
  }

  @Test func aNewReleaseTakesOverAtTheNextStartInTheSameFolder() async throws {
    defer { try? FileManager.default.removeItem(at: support) }

    let old = ExtensionFolder(for: Self.release(Data("old".utf8)), in: support)
    let new = ExtensionFolder(for: Self.release(Data("new".utf8)), in: support)

    #expect(try old.folderAtStart() == nil)

    try await old.add(Data("old".utf8), unpack: Self.unpack)
    let folder = try #require(try old.folderAtStart())

    #expect(!new.isReady)
    #expect(try new.folderAtStart() == folder)

    try await new.add(Data("new".utf8), unpack: Self.unpack)
    #expect(new.isReady)
    #expect(try Data(contentsOf: folder.appending(path: "manifest.json")) == Data("old".utf8))

    #expect(try new.folderAtStart() == folder)
    #expect(try Data(contentsOf: folder.appending(path: "manifest.json")) == Data("new".utf8))
    #expect(new.isReady)
  }

  @Test func aCopyChromiumCannotStartIsReplaced() async throws {
    defer { try? FileManager.default.removeItem(at: support) }

    let folder = ExtensionFolder(for: Self.release(Data("one".utf8)), in: support)

    try await folder.add(Data("one".utf8), unpack: Self.unpack)
    let current = try #require(try folder.folderAtStart())

    folder.distrust()
    #expect(!folder.isReady)
    #expect(try folder.folderAtStart() == nil)

    try await folder.add(Data("one".utf8), unpack: Self.unpack)
    #expect(try folder.folderAtStart() == current)
  }

  @Test func aFailedUnpackKeepsTheReleaseThatWorks() async throws {
    defer { try? FileManager.default.removeItem(at: support) }

    let old = ExtensionFolder(for: Self.release(Data("old".utf8)), in: support)
    let new = ExtensionFolder(for: Self.release(Data("new".utf8)), in: support)

    try await old.add(Data("old".utf8), unpack: Self.unpack)
    let folder = try #require(try old.folderAtStart())

    await #expect(throws: Broken.self) {
      try await new.add(Data("new".utf8)) { archive, folder in
        try Self.unpack(archive, into: folder)
        throw Broken()
      }
    }

    #expect(!new.isReady)
    #expect(try new.folderAtStart() == folder)
  }
}
