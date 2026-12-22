import Foundation

struct ConnectorDraft {
  var url: String
  var token = ""

  init(url: String? = nil) { self.url = url ?? "" }

  var typedURL: String { url.trimmingCharacters(in: .whitespacesAndNewlines) }
  var typedToken: String { token.trimmingCharacters(in: .whitespacesAndNewlines) }
  var newToken: String? { token.isEmpty ? nil : typedToken }

  func changes(from saved: String?) -> Int { (url == saved ?? "" ? 0 : 1) + (token.isEmpty ? 0 : 1) }
}
