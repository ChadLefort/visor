import WebKit

extension WKWebViewConfiguration {
  convenience init(pagesIn storage: WKWebsiteDataStore) {
    self.init()
    websiteDataStore = storage

    #if canImport(UIKit)
      // oxlint-disable-next-line visor/comments -- an iPhone's default
      // Without it, any video that starts playing in the page takes the whole screen.
      allowsInlineMediaPlayback = true
    #endif
  }
}
