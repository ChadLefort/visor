import Foundation

enum SiteLayout: String, CaseIterable, Hashable {
  case phone, desktop

  var title: String {
    switch self {
    case .phone: "Phone"
    case .desktop: "Desktop"
    }
  }

  var symbol: String {
    switch self {
    case .phone: "iphone"
    case .desktop: "desktopcomputer"
    }
  }

  static var remembered: SiteLayout {
    get { UserDefaults.standard.string(forKey: SiteSettings.layout).flatMap(SiteLayout.init) ?? .phone }
    set { UserDefaults.standard.set(newValue.rawValue, forKey: SiteSettings.layout) }
  }
}
