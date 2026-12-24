import Foundation

public struct MediaAnswers: Codable, Equatable, Sendable {
  private var sites: [PageOrigin: [PageDevice: Bool]] = [:]

  public init() {}

  public subscript(_ origin: PageOrigin) -> [PageDevice: Bool] { sites[origin] ?? [:] }

  public func allowed(_ origin: PageOrigin) -> Set<PageDevice> { Set(self[origin].filter(\.value).keys) }

  public mutating func remember(_ allowed: Bool, _ devices: Set<PageDevice>, for origin: PageOrigin) {
    for device in devices { sites[origin, default: [:]][device] = allowed }
  }

  public mutating func forget(_ origin: PageOrigin) { sites[origin] = nil }

  func missing(for request: MediaRequest) -> Set<PageDevice> { request.devices.subtracting(self[request.origin].keys) }

  func answer(_ request: MediaRequest) -> Bool? {
    let known = self[request.origin]

    if request.devices.contains(where: { known[$0] == false }) { return false }

    return missing(for: request).isEmpty ? true : nil
  }
}
