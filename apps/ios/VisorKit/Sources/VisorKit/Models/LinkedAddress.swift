import Foundation

extension LinkView {
  /// Any member in the linked group a link points at, including the currently viewed instance.
  public func member(at url: URL) -> LinkMember? {
    members.first { URL(string: $0.url)?.sameOrigin(as: url) ?? false }
  }

  /// The other instance a link points at, as two Visors on one machine share a host and differ by port.
  public func other(at url: URL) -> LinkMember? {
    others.first { URL(string: $0.url)?.sameOrigin(as: url) ?? false }
  }
}

extension URL {
  func sameOrigin(as other: URL) -> Bool {
    let port = { (url: URL) in url.port ?? (url.scheme == "https" ? 443 : 80) }

    return scheme == other.scheme && host() == other.host() && port(self) == port(other)
  }
}
