import Foundation

public struct DeskNotice: Decodable, Sendable, Hashable {
  public static var linkRequest: String { Contract.shared.notifications.linkRequest }

  public let title: String
  public let body: String
  public let path: String
  public let tag: String

  public init?(_ event: ServerSentEvent) {
    guard event.kind == .notice,
      let notice = try? VisorClient.decoder.decode(DeskNotice.self, from: Data(event.data.utf8))
    else { return nil }

    self = notice
  }

  public var missingFromNeeds: Bool { tag == Self.linkRequest }
  public var link: DeepLink? { DeepLink.fromPath(path) }
}

extension VisorClient {
  static var deskNoticesPath: String { path(Contract.shared.pushEndpoints.notices, ["desktop": "1"]) }

  public func deskNotices() -> LiveStream { LiveStream(client: self, path: Self.deskNoticesPath) }
}
