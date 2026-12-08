import Foundation

extension VisorClient {
  public func reopens(on renewed: VisorClient?) -> Bool {
    guard let renewed, renewed !== self else { return false }

    return renewed.server.origin == server.origin
  }
}
