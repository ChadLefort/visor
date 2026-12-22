import Foundation

@MainActor
public protocol Fetching: AnyObject {
  associatedtype Value

  var value: Value? { get }
  var problem: String? { get }
}

extension Cached: Fetching {}

extension Pages: Fetching {
  public var value: [Page]? { pages.isEmpty ? nil : pages }
}
