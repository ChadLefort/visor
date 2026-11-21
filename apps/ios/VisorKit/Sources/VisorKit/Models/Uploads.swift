import Foundation

/// A file kept for a message by `POST /api/uploads`, under the profile's uploads folder.
public struct UploadedFile: Codable, Sendable, Hashable, Identifiable {
  public let id: String
  public let name: String
  public let size: Double
  public let path: String

  /// Files go to the server whole, 25 MB at most, as base64.
  public static let maxBytes = 25 * 1024 * 1024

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

  private static func isSize(_ size: String) -> Bool {
    let pieces = size.split(separator: " ")

    guard pieces.count == 2, ["B", "KB", "MB"].contains(pieces[1]) else { return false }

    let number = pieces[0].split(separator: ".", omittingEmptySubsequences: false)

    return (1...2).contains(number.count) && number[0].allSatisfy(\.isNumber) && !number[0].isEmpty
      && (number.count == 1 || (number[1].count == 1 && number[1].allSatisfy(\.isNumber)))
  }
}
