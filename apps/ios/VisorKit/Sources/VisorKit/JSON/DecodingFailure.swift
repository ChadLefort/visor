import Foundation

extension DecodingError {
  /// Where decoding stopped and why, like "tickets.3.status: not a string", to show and report.
  public var summary: String {
    let (context, reason): (Context, String) =
      switch self {
      case .typeMismatch(let type, let context): (context, "expected \(type)")
      case .valueNotFound(let type, let context): (context, "missing \(type)")
      case .keyNotFound(let key, let context): (context, "missing key \(key.stringValue)")
      case .dataCorrupted(let context): (context, context.debugDescription)
      @unknown default: (Context(codingPath: [], debugDescription: ""), "unreadable")
      }

    let path = context.codingPath.map { $0.intValue.map(String.init) ?? $0.stringValue }.joined(separator: ".")

    return path.isEmpty ? reason : "\(path): \(reason)"
  }
}
