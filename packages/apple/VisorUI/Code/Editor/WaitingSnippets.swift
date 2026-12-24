import Foundation
import Observation
import VisorKit

@Observable
final class WaitingSnippets {
  static let shared = WaitingSnippets()

  private var waiting: [String: [CodeSnippet]] = [:]

  func items(in folder: String?, on server: URL?) -> [CodeSnippet] {
    Self.key(folder, server).flatMap { waiting[$0] } ?? []
  }

  func add(_ snippets: [CodeSnippet], on server: URL?) {
    for snippet in snippets {
      guard let key = Self.key(snippet.folder, server) else { return }

      waiting[key] = (waiting[key] ?? []).adding(snippet)
    }
  }

  func remove(_ snippets: [CodeSnippet], on server: URL?) {
    for snippet in snippets {
      guard let key = Self.key(snippet.folder, server) else { return }

      waiting[key]?.removeAll { $0.id == snippet.id }
    }
  }

  func forget() { waiting = [:] }

  private static func key(_ folder: String?, _ server: URL?) -> String? {
    guard let folder, let server else { return nil }

    return "\(server.absoluteString) \(folder)"
  }
}
