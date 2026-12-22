import Foundation

public struct ExtensionAccess: Equatable, Sendable {
  private static let everySiteWords = "Read and change all your data on all websites"

  // oxlint-disable-next-line visor/comments -- Chrome's own warnings, from its permission_message_rules
  private static let words = [
    "bookmarks": "Read and change your bookmarks",
    "clipboardRead": "Read data you copy and paste",
    "clipboardWrite": "Modify data you copy and paste",
    "contentSettings": "Change your settings that control websites' access to features such as cookies and the camera",
    "declarativeNetRequest": "Block content on any page",
    "desktopCapture": "Capture content of your screen",
    "downloads": "Manage your downloads",
    "favicon": "Read the icons of the websites you visit",
    "geolocation": "Detect your physical location",
    "history": "Read and change your browsing history",
    "identity.email": "Know your email address",
    "management": "Manage your apps, extensions and themes",
    "nativeMessaging": "Communicate with other apps on this Mac",
    "notifications": "Display notifications",
    "pageCapture": "Read and change all your data on all websites",
    "privacy": "Change your privacy-related settings",
    "readingList": "Read and change entries in the reading list",
    "tabGroups": "View and manage your tab groups",
    "tabs": "Read your browsing history",
    "topSites": "Read a list of your most frequently visited websites",
    "ttsEngine": "Read all text spoken using synthesized speech",
    "webNavigation": "Read your browsing history",
  ]
  private static let everySite = Set(["debugger", "pageCapture", "proxy", "tabCapture"])
  private static let partOfEverySite = Set(
    ["declarativeNetRequest", "favicon", "tabs", "topSites", "webNavigation"].compactMap { words[$0] })

  private let readsEverySite: Bool
  private let sites: Set<String>
  private let powers: Set<String>

  init(permissions: [String], sites patterns: [String]) {
    let hosts = Set(patterns.compactMap(Self.host))

    readsEverySite = hosts.contains("*") || !Self.everySite.isDisjoint(with: permissions)
    sites = hosts.subtracting(["*"])
    powers = Set(permissions.filter { !Self.everySite.contains($0) }.compactMap { Self.words[$0] })
  }

  public var list: [String] {
    var hidden = readsEverySite ? Self.partOfEverySite : []

    if let changes = Self.words["history"], powers.contains(changes), let reads = Self.words["tabs"] {
      hidden.insert(reads)
    }

    return pages + powers.subtracting(hidden).sorted()
  }

  public func beyond(_ old: ExtensionAccess) -> ExtensionAccess {
    ExtensionAccess(
      readsEverySite: readsEverySite && !old.readsEverySite,
      sites: old.readsEverySite ? [] : sites.filter { site in !old.sites.contains { Self.covers($0, site) } },
      powers: powers.subtracting(old.powers).subtracting(old.readsEverySite ? Self.partOfEverySite : []))
  }

  private init(readsEverySite: Bool, sites: Set<String>, powers: Set<String>) {
    self.readsEverySite = readsEverySite
    self.sites = sites
    self.powers = powers
  }

  private var pages: [String] {
    if readsEverySite { return [Self.everySiteWords] }

    let names = Set(sites.map { String($0.trimmingPrefix("*.")) }).sorted()

    switch names.count {
    case 0: return []
    case ...3: return ["Read and change your data on \(names.formatted(.list(type: .and)))"]
    default: return ["Read and change your data on \(names.count) websites, such as \(names[0]) and \(names[1])"]
    }
  }

  private static func covers(_ old: String, _ new: String) -> Bool {
    old == new || (old.hasPrefix("*.") && (new.hasSuffix(old.dropFirst()) || new == old.dropFirst(2)))
  }

  static func host(_ pattern: String) -> String? {
    if pattern == "<all_urls>" { return "*" }

    guard let scheme = pattern.range(of: "://"), ["*", "http", "https"].contains(pattern[..<scheme.lowerBound]) else {
      return nil
    }

    return pattern[scheme.upperBound...].split(separator: "/", omittingEmptySubsequences: false).first.map(String.init)
  }
}
