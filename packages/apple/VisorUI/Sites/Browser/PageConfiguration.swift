import WebKit

extension WKWebViewConfiguration {
  convenience init(pagesIn storage: WKWebsiteDataStore) {
    self.init()
    websiteDataStore = storage

    #if canImport(UIKit)
      // oxlint-disable-next-line visor/comments -- without it, an iPhone plays any video in the page full screen
      allowsInlineMediaPlayback = true
    #endif
  }
}
