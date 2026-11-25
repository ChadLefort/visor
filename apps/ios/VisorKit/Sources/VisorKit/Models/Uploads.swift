import Foundation

/// A file kept for a message by `POST /api/uploads`, under the profile's uploads folder.
public struct UploadedFile: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let name: String
  public let size: Double
  public let path: String

  /// Bytes as the web shows them, like "1.2 MB".
  public static func formatSize(_ bytes: Double) -> String {
    if bytes < 1024 { return "\(Int(bytes)) B" }

    if bytes < 1024 * 1024 { return String(format: "%.1f KB", bytes / 1024) }

    return String(format: "%.1f MB", bytes / 1024 / 1024)
  }

  /// A message with its files listed after the text, one line each, which Visor reads to find them,
  /// as `withFiles` in `packages/shared/src/uploads.ts` writes them.
  public static func withFiles(_ text: String, _ files: [UploadedFile]) -> String {
    let lines = files.map { "📎 \($0.name) (\(formatSize($0.size))) \($0.path)" }.joined(separator: "\n")

    return [text, lines].filter { !$0.isEmpty }.joined(separator: "\n\n")
  }

  /// A file a message lists, as `messageFiles` in `packages/shared/src/uploads.ts` reads it back.
  public struct Listed: Sendable, Hashable, Identifiable {
    public let id: String
    public let name: String
    public let size: String
    public let path: String
  }

  /// The files a message lists, and its text without them.
  public static func messageFiles(_ text: String) -> (text: String, files: [Listed]) {
    var files: [Listed] = []

    let rest = text.components(separatedBy: "\n").filter { line in
      guard let file = listed(line) else { return true }

      files.append(file)

      return false
    }

    return (rest.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines), files)
  }

  // "📎 name (1.2 MB) /…/uploads/<32 hex>/name", with the size and the id checked as the web checks them.
  private static func listed(_ line: String) -> Listed? {
    // A file's name has no slash, so the first ") /" ends the size and starts the path.
    guard line.hasPrefix("📎 "), let close = line.range(of: ") /") else { return nil }

    let head = line[line.index(line.startIndex, offsetBy: 2)..<close.lowerBound]

    guard let open = head.range(of: " (", options: .backwards) else { return nil }

    let name = String(head[..<open.lowerBound])
    let size = String(head[open.upperBound...])
    let path = String(line[line.index(before: close.upperBound)...])
    let parts = path.components(separatedBy: "/")

    guard
      !name.isEmpty, path.hasPrefix("/"), parts.count >= 4, parts[parts.count - 3] == "uploads",
      let file = parts.last, !file.isEmpty, isSize(size)
    else { return nil }

    let id = parts[parts.count - 2]

    guard id.count == 32, id.allSatisfy({ "0123456789abcdef".contains($0) }) else { return nil }

    return Listed(id: id, name: file, size: size, path: path)
  }

  /// Why a file can't go with a message: it's larger than the server takes.
  public static func tooLarge(_ name: String) -> String {
    "\(name) is over \(formatSize(Double(AttachmentLimits.server.fileBytes)))."
  }

  /// Writes the body `POST /api/uploads` takes, `{"name": …, "data": <base64>}`, to a file a piece
  /// at a time, so a large file never sits in memory whole, or twice over as base64.
  static func writeUploadBody(name: String, contents: URL, terminal: Bool = false, to body: URL) throws {
    guard FileManager.default.createFile(atPath: body.path(), contents: nil) else {
      throw CocoaError(.fileWriteUnknown, userInfo: [NSFilePathErrorKey: body.path()])
    }

    let input = try FileHandle(forReadingFrom: contents)
    let output = try FileHandle(forWritingTo: body)

    defer {
      try? input.close()
      try? output.close()
    }

    let quoted = String(decoding: try JSONEncoder().encode(name), as: UTF8.self)

    try output.write(contentsOf: Data(#"{"name":\#(quoted),\#(terminal ? #""terminal":true,"# : "")"data":""#.utf8))

    // A multiple of three bytes, so each piece's base64 joins the next without padding between.
    while let piece = try input.read(upToCount: 3 * 256 * 1024), !piece.isEmpty {
      try output.write(contentsOf: piece.base64EncodedData())
    }

    try output.write(contentsOf: Data(#""}"#.utf8))
  }

  private static func isSize(_ size: String) -> Bool {
    let pieces = size.split(separator: " ")

    guard pieces.count == 2, ["B", "KB", "MB"].contains(pieces[1]) else { return false }

    let number = pieces[0].split(separator: ".", omittingEmptySubsequences: false)

    return (1...2).contains(number.count) && number[0].allSatisfy(\.isNumber) && !number[0].isEmpty
      && (number.count == 1 || (number[1].count == 1 && number[1].allSatisfy(\.isNumber)))
  }
}

extension VisorClient {
  /// Keeps a file for a message with `POST /api/uploads`, sending its body from a file written beside
  /// it a piece at a time.
  /// A terminal's upload belongs to no conversation, so Visor keeps it apart for Settings to clear.
  public func upload(_ file: URL, name: String, terminal: Bool = false) async throws -> UploadedFile {
    let body = FileManager.default.temporaryDirectory.appending(path: "upload-\(UUID().uuidString).json")

    defer { try? FileManager.default.removeItem(at: body) }

    try UploadedFile.writeUploadBody(name: name, contents: file, terminal: terminal, to: body)

    return try await post("/api/uploads", bodyFile: body)
  }

  public func terminalUploads() async throws -> TerminalUploads { try await get("/api/uploads/terminal") }

  public func clearTerminalUploads() async throws { try await send("/api/uploads/terminal/clear") }
}

/// What the terminals' photos and videos hold on Visor's Mac.
public struct TerminalUploads: Decodable, Sendable, Equatable {
  public let files: Int
  public let bytes: Int
}
