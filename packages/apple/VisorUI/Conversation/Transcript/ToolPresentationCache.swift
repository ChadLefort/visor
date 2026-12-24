import Foundation
import VisorKit

enum ToolPresentationCache {
  private struct Key: Hashable {
    let id: String
    let name: String
    let argumentsCount: Int
    let argumentsHash: Int
    let resultID: String?
    let outputCount: Int
    let failed: Bool
    let running: Bool
  }

  private static var entries: [Key: ToolPresentation] = [:]

  static func of(_ call: ToolCall) -> ToolPresentation {
    if let live = call.live, !live.output.isEmpty { return ToolPresentation(call) }

    let rawOutput = call.result?.text ?? ""
    let arguments = call.message.toolArguments ?? ""
    let key = Key(
      id: call.id,
      name: call.name,
      argumentsCount: arguments.utf8.count,
      argumentsHash: arguments.hashValue,
      resultID: call.result?.id,
      outputCount: rawOutput.utf8.count,
      failed: call.failed,
      running: call.running)

    if let cached = entries[key] { return cached }

    if entries.count >= 1024 { entries.removeAll(keepingCapacity: true) }

    let presentation = ToolPresentation(call)

    entries[key] = presentation

    return presentation
  }
}
