import Foundation

extension LinkView {
  /// Any member in the linked group a link points at, including the currently viewed instance.
  public func member(at url: URL) -> LinkMember? {
    members.first { URL(string: $0.url)?.sameOrigin(as: url) ?? false }
  }
}

extension URL {
  public func sameOrigin(as other: URL) -> Bool {
    let port = { (url: URL) in url.port ?? (url.scheme?.lowercased() == "https" ? 443 : 80) }

    return scheme?.lowercased() == other.scheme?.lowercased() && host()?.lowercased() == other.host()?.lowercased()
      && port(self) == port(other)
  }
}
