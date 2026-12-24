import Foundation
import OSLog
import VisorKit

enum CodeLog {
  static let logger = Log.code

  static func info(_ message: String) {
    logger.info("\(message, privacy: .public)")
  }

  static func notice(_ message: String) {
    logger.notice("\(message, privacy: .public)")
  }

  static func error(_ message: String) {
    logger.error("\(message, privacy: .public)")
  }

  static func bridgeIn(_ message: EditorMessage) {
    switch message {
    case .ready:
      logger.info("bridge<- ready")
    case .selection(let selected):
      logger.info("bridge<- selection \(selected)")
    case .dialog(let open):
      logger.info("bridge<- dialog \(open)")
    case .comments(let report):
      logger.info("bridge<- comments count=\(report.threads.count)")
    case .compose(let request):
      logger.info("bridge<- compose path=\(request.draft.path, privacy: .public)")
    case .open(let ids):
      logger.info("bridge<- open count=\(ids.count)")
    case .snippet(let snippet):
      logger.info("bridge<- snippet \(snippet.label, privacy: .public)")
    case .reveal(let reveal):
      logger.info("bridge<- reveal path=\(reveal.path, privacy: .public)")
    case .tabs(let report):
      logger.info(
        "bridge<- tabs active=\(report.active ?? "none", privacy: .public) count=\(report.tabs.count)")
    case .changes(let report):
      logger.info("bridge<- changes scope=\(report.scope, privacy: .public)")
    case .commit:
      logger.info("bridge<- commit")
    case .key(let action):
      logger.info("bridge<- key \(action, privacy: .public)")
    case .gitFile(let report):
      logger.info("bridge<- gitFile path=\(report.path, privacy: .public)")
    case .review(let drafts):
      logger.info("bridge<- review drafts=\(drafts)")
    case .unavailable(let file):
      logger.info("bridge<- unavailable path=\(file.path, privacy: .public)")
    case .history(let history):
      logger.info("bridge<- history back=\(history.back) forward=\(history.forward)")
    case .log(let text):
      pageLog(text)
    }
  }

  static func bridgeOut(_ method: EditorMethod, input: Any) {
    if let path = extractPath(from: input) {
      logger.info("bridge-> \(method.rawValue, privacy: .public) path=\(path, privacy: .public)")
    } else {
      logger.info("bridge-> \(method.rawValue, privacy: .public)")
    }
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

  static func branch(
    _ name: String, active: String?, pending: String?, ready: Bool, tabsReported: Bool, visible: Bool
  ) {
    logger.info(
      "branch=\(name, privacy: .public) visible=\(visible) ready=\(ready) tabs=\(tabsReported) active=\(active ?? "none", privacy: .public) pending=\(pending ?? "none", privacy: .public)"
    )
  }

  private static func extractPath(from input: Any) -> String? {
    guard let dict = input as? [String: Any] else { return nil }

    if let path = dict["path"] as? String { return path }
    if let file = dict["file"] as? String { return file }
    if let folder = dict["folder"] as? String { return folder }

    return nil
  }
}
