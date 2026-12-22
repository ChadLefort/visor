import SwiftUI

extension View {
  func pageTitle(_ title: String, more: String? = nil, subtitle: String? = nil) -> some View {
    pageTitle(title, more: more, subtitle: subtitle, menu: Optional<EmptyView>.none)
  }

  func pageTitle(_ title: String, more: String? = nil, subtitle: String? = nil, menu: (some View)?) -> some View {
    modifier(PageTitleBar(title: title, more: more, subtitle: subtitle, menu: menu))
  }
}
