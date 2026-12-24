#if os(macOS)
  import CoreServices
  import Foundation

  // oxlint-disable-next-line visor/comments -- Chromium writes straight to the path it is given and replaces what is there
  /// Holds one download until it is whole, so the folder it is meant for never gets half a file or loses one.
  public struct DownloadFolder: Sendable {
    private let folder: URL
    private let staging: URL

    public init(for folder: URL) throws {
      self.folder = folder
      staging = try FileManager.default.url(
        for: .itemReplacementDirectory, in: .userDomainMask, appropriateFor: folder, create: true)
    }

    public var file: URL { staging.appending(path: "download") }

    public func discard() { try? FileManager.default.removeItem(at: staging) }

    public func keep(as name: DownloadName) throws -> URL {
      defer { discard() }

      var file = file
      var marks = URLResourceValues()

      marks.quarantineProperties = [
        kLSQuarantineTypeKey as String: kLSQuarantineTypeWebDownload as String,
        kLSQuarantineAgentNameKey as String: "Visor",
      ]
      try file.setResourceValues(marks)

      var number = 0

      while true {
        let target = folder.appending(path: name.copy(number))

        // oxlint-disable-next-line visor/comments -- FileManager looks for an existing file first and then moves, which another app can get between
        if renamex_np(file.path, target.path, UInt32(RENAME_EXCL)) == 0 { return target }

        guard errno == EEXIST else { throw POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO) }

        number += 1
      }
    }
  }
#endif
