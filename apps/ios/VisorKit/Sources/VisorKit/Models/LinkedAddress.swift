import Foundation

extension LinkView {
  /// The other instance a link points at, by its host and port, as two Visors on one machine share a
  /// host and differ by port.
  public func other(at url: URL) -> LinkMember? {
    let port = { (url: URL) in url.port ?? (url.scheme == "http" ? 80 : 443) }

    return others.first { URL(string: $0.url).map { $0.host() == url.host() && port($0) == port(url) } ?? false }
  }
}
