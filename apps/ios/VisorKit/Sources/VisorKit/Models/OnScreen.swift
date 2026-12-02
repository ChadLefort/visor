import Foundation

public struct OnScreen: Equatable, Sendable {
  public let link: DeepLink
  public let visor: String?

  public init(_ link: DeepLink, on visor: String?) {
    self.link = link
    self.visor = visor
  }
}

extension PushAlert {
  public func isAbout(_ screen: OnScreen) -> Bool {
    guard let url else {
      return screen.visor == nil && (key.map(DeepLink.chat) ?? path.flatMap(DeepLink.fromPath)) == screen.link
    }

    guard let link = URL(string: url), let visor = screen.visor.flatMap(URL.init(string:)) else { return false }

    return link.sameOrigin(as: visor) && DeepLink.fromPath(link.path(percentEncoded: true)) == screen.link
  }
}
