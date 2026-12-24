import Foundation

public enum PageDevice: String, CaseIterable, Codable, Sendable {
  case camera, microphone

  public static func names(_ devices: Set<PageDevice>) -> String {
    allCases.filter(devices.contains).map(\.rawValue).formatted(.list(type: .and).locale(Locale(identifier: "en_US")))
  }
}

public struct MediaRequest: Equatable, Identifiable, Sendable {
  // oxlint-disable-next-line visor/comments -- the numbers are Chromium's own cef_media_access_permission_types_t
  /// The numbers of `cef_media_access_permission_types_t`. The other two are for recording the screen.
  private static let permissions: [PageDevice: UInt32] = [.microphone: 1, .camera: 2]

  public let id: UInt32
  public let origin: PageOrigin
  public let page: PageOrigin
  public let devices: Set<PageDevice>

  public init?(id: UInt32, origin: String, page: String, permissions: UInt32) {
    let asked = Self.permissions.filter { permissions & $0.value != 0 }

    guard let origin = PageOrigin(origin), let page = PageOrigin(page), !asked.isEmpty,
      asked.values.reduce(0, |) == permissions
    else { return nil }

    self.id = id
    self.origin = origin
    self.page = page
    devices = Set(asked.keys)
  }

  public func line(for devices: Set<PageDevice>) -> String {
    let place = origin == page ? "" : ", shown inside \(page.name),"

    return "\(origin.name)\(place) wants to use your \(PageDevice.names(devices))."
  }
}
