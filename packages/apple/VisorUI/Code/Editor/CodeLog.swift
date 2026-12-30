import Foundation
import OSLog
import VisorKit

enum CodeLog {
  static let logger = Log.code

  static func error(_ message: String) {
    logger.error("\(message, privacy: .public)")
  }

  static func bridgeOutError(_ method: EditorMethod, input: Any, error: any Error) {
    let path = extractPath(from: input)
    let suffix = path.map { " path=\($0)" } ?? ""

    Diagnostics.recordError(
      error, category: .code, area: "editor", context: "bridge-> \(method.rawValue)\(suffix)")
  }

  static func pageLog(_ text: String) {
    let clean = text.replacingOccurrences(of: "\n", with: " ").prefix(240)

    logger.notice("page: \(String(clean), privacy: .public)")
  }

  static func reload(_ reason: String, count: Int? = nil) {
    if let count {
      logger.notice("reload (\(count)): \(reason, privacy: .public)")
    } else {
      logger.notice("reload: \(reason, privacy: .public)")
    }
  }

  private static func extractPath(from input: Any) -> String? {
    guard let dict = input as? [String: Any] else { return nil }

    if let path = dict["path"] as? String { return path }
    if let file = dict["file"] as? String { return file }
    if let folder = dict["folder"] as? String { return folder }

    return nil
  }
}
