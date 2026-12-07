import Foundation

extension DecodingError {
  public var summary: String { summary(below: 0) }

  func summary(below depth: Int) -> String {
    let (context, reason): (Context, String) =
      switch self {
      case .typeMismatch(let type, let context): (context, "expected \(type)")
      case .valueNotFound(let type, let context): (context, "missing \(type)")
      case .keyNotFound(let key, let context): (context, "missing key \(key.stringValue)")
      case .dataCorrupted(let context): (context, context.debugDescription)
      @unknown default: (Context(codingPath: [], debugDescription: ""), "unreadable")
      }

    let path = context.codingPath.dropFirst(depth).map { $0.intValue.map(String.init) ?? $0.stringValue }.joined(
      separator: ".")

    return path.isEmpty ? reason : "\(path): \(reason)"
  }
}
