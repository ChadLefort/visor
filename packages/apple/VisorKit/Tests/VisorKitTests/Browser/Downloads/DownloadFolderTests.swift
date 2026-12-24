#if os(macOS)
  import Foundation
  import Testing

  @testable import VisorKit

  struct DownloadFolderTests {
    private let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)

    init() throws { try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true) }

    private func download(_ text: String, as name: String) throws -> URL {
      let download = try DownloadFolder(for: folder)
      try Data(text.utf8).write(to: download.file)

      return try download.keep(as: DownloadName(suggested: name))
    }

    @Test func neverReplacesAFileThatIsThere() throws {
      defer { try? FileManager.default.removeItem(at: folder) }

      let mine = folder.appending(path: "report.pdf")
      try Data("mine".utf8).write(to: mine)
      try FileManager.default.createSymbolicLink(
        at: folder.appending(path: "report (1).pdf"), withDestinationURL: folder.appending(path: "nowhere"))

      let saved = try download("theirs", as: "report.pdf")

      #expect(saved.lastPathComponent == "report (2).pdf")
      #expect(try String(contentsOf: saved, encoding: .utf8) == "theirs")
      #expect(try String(contentsOf: mine, encoding: .utf8) == "mine")
    }

    @Test func aSavedFileIsMarkedAsDownloaded() throws {
      defer { try? FileManager.default.removeItem(at: folder) }

      let saved = try download("theirs", as: "tool.command")

      #expect(getxattr(saved.path, "com.apple.quarantine", nil, 0, 0, 0) > 0)
    }

    @Test func aFolderThatIsGoneFailsAndLeavesNothingBehind() throws {
      let download = try DownloadFolder(for: folder)
      try Data("theirs".utf8).write(to: download.file)
      try FileManager.default.removeItem(at: folder)

      #expect(throws: POSIXError(.ENOENT)) { try download.keep(as: DownloadName(suggested: "report.pdf")) }
      #expect(!FileManager.default.fileExists(atPath: download.file.path))
    }
  }
#endif
