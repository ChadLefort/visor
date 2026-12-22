import Foundation

public struct NewTabReturn: Sendable, Hashable {
  public let url: URL
  public let says: String

  public init?(_ query: String, first: NewTabPage.Item?, engine: SearchEngine) {
    let words = query.trimmingCharacters(in: .whitespacesAndNewlines)

    guard !words.isEmpty else { return nil }

    if let typed = BrowserAddressFormatting.directURL(words) {
      url = typed
      says = "Return opens \(NewTabPage.Item.short(typed.absoluteString))"
    } else if let first, let found = URL(string: first.url) {
      url = found
      says = "Return opens \(first.title == first.address ? first.title : "\(first.title), \(first.address)")"
    } else if let search = engine.url(for: words) {
      url = search
      says = "Return searches \(engine.name) for \"\(words)\""
    } else {
      return nil
    }
  }
}
