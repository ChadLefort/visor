import Foundation

struct SettingsSections: Decodable, Sendable {
  let groups: [String]
  let sections: [SettingsSection]
}

public struct SettingsSection: Decodable, Sendable, Hashable, Identifiable {
  public struct Control: Decodable, Sendable, Hashable, Identifiable {
    public let id: String
    public let label: String
  }

  public enum Place: String, Decodable, Sendable {
    case windowLook, background, permissions, imageGeneration
  }

  public struct Found: Equatable, Sendable {
    public let section: SettingsSection
    public let results: [Result]
  }

  public struct Result: Decodable, Equatable, Sendable {
    public let label: String
    public let setting: String?
  }

  public let id: String
  public let group: String
  public let title: String
  let icon: String
  let brand: Bool
  public let terms: [String]
  public let settings: [Control]
  public let shownWhen: Place?

  public static var groups: [String] { Contract.shared.settingsSections.groups }

  public static func shown(on places: Set<Place>) -> [SettingsSection] {
    Contract.shared.settingsSections.sections.filter { $0.shownWhen.map(places.contains) ?? true }
  }

  public static func find(_ id: String) -> SettingsSection? {
    Contract.shared.settingsSections.sections.first { $0.id == id }
  }

  public static func webPath(_ id: String) -> String? { find(id).map { "settings/\($0.id)" } }

  public var brandMark: String? {
    if brand { return "Brand-\(icon)" }

    return Self.drawn.contains(icon) ? "Icon-\(icon)" : nil
  }

  public var systemImage: String { Self.symbols[icon] ?? "gearshape" }

  private static let drawn: Set = ["FolderGit2", "HousePlug"]

  private static let symbols = [
    "CircleUser": "person.crop.circle", "Palette": "paintpalette", "Keyboard": "keyboard",
    "FilePenLine": "square.and.pencil", "Bell": "bell", "CalendarDays": "calendar", "PanelLeft": "sidebar.left",
    "Brain": "brain", "ScrollText": "scroll", "BookBookmark": "book.closed", "KeyRound": "key", "Image": "photo",
    "Blocks": "square.grid.2x2", "Workflow": "flowchart", "ListChecks": "checklist",
    "Network": "network", "Globe": "globe", "Puzzle": "puzzlepiece.extension", "Frame": "photo.artframe",
    "AppWindow": "macwindow", "Power": "power", "ShieldCheck": "checkmark.shield", "Smartphone": "iphone",
    "ArchiveArrowUp": "archivebox", "SlidersHorizontal": "slider.horizontal.3",
    "CircleQuestionMark": "questionmark.circle", "HardDrive": "internaldrive",
  ]

  public static func search(_ sections: [SettingsSection], _ query: String) -> [Found] {
    let term = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

    guard !term.isEmpty else { return [] }

    let has = { (text: String) in text.lowercased().contains(term) }

    return sections.compactMap { section in
      let settings = section.settings.filter { has($0.label) }.map { Result(label: $0.label, setting: $0.id) }
      let named =
        (has(section.title) || section.terms.contains(where: has)) && !settings.contains { $0.label == section.title }
      let results = named ? [Result(label: section.title, setting: nil)] + settings : settings

      return results.isEmpty ? nil : Found(section: section, results: results)
    }
  }
}
