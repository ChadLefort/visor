import Foundation
import Testing

@testable import VisorKit

struct ExtensionFolderTests {
  private struct Broken: Error {}

  private let support: URL
  private let folder: ExtensionFolder
  private let store: StoreFixture

  init() throws {
    support = try FileManager.default.url(
      for: .itemReplacementDirectory, in: .userDomainMask, appropriateFor: .temporaryDirectory, create: true)
    store = try StoreFixture()
    folder = ExtensionFolder(of: store.id, in: support)
  }

  private func package(_ version: String, asks permissions: String = "") throws -> StorePackage {
    let manifest =
      #"{"name":"__MSG_name__","default_locale":"nl","version":"\#(version)","permissions":[\#(permissions)]}"#

    return try StorePackage(try store.file(Data(manifest.utf8)), of: store.id, publisher: store.google)
  }

  private static func unpack(_ archive: URL, into folder: URL) throws {
    try FileManager.default.copyItem(at: archive, to: folder.appending(path: "manifest.json"))
    try write(#"{"name":{"message":"Naam"},"other":{"message":"Anders"}}"#, to: folder, "nl")
    try write(#"{"Name":{"message":"Name"}}"#, to: folder, "en")
  }

  private static func write(_ words: String, to folder: URL, _ language: String) throws {
    let place = folder.appending(path: "_locales/\(language)")

    try FileManager.default.createDirectory(at: place, withIntermediateDirectories: true)
    try Data(words.utf8).write(to: place.appending(path: "messages.json"))
  }

  @Test func aNewVersionWaitsUntilItsAskedFor() async throws {
    defer { try? FileManager.default.removeItem(at: support) }

    try await folder.unpack(try package("1"), with: Self.unpack)
    #expect(folder.current == nil)

    try folder.useDownload()
    let first = try #require(folder.current)

    #expect(first.name == "Name")
    #expect(folder.extra == nil)

    try await folder.unpack(try package("2"), with: Self.unpack)
    try folder.keepDownloadWaiting()
    #expect(folder.current?.manifest.version == "1")
    #expect(folder.extra?.list == [])

    try folder.useWaiting()
    #expect(folder.current?.manifest.version == "2")
    #expect(folder.current?.folder == first.folder)
    #expect(folder.waiting == nil)
  }

  @Test func aVersionThatWantsMoreSaysWhat() async throws {
    defer { try? FileManager.default.removeItem(at: support) }

    try await folder.unpack(try package("1"), with: Self.unpack)
    try folder.useDownload()
    try await folder.unpack(try package("2", asks: #""history""#), with: Self.unpack)
    try folder.keepDownloadWaiting()

    #expect(folder.extra?.list == ["Read and change your browsing history"])
  }

  @Test func aFailedUnpackKeepsTheVersionThatWorks() async throws {
    defer { try? FileManager.default.removeItem(at: support) }

    try await folder.unpack(try package("1"), with: Self.unpack)
    try folder.useDownload()

    let next = try package("2")

    await #expect(throws: Broken.self) { try await folder.unpack(next) { _, _ in throw Broken() } }
    #expect(folder.current?.manifest.version == "1")
    #expect(folder.waiting == nil)
  }
}
