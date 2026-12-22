import SwiftUI
import VisorKit

enum BrowserBarItem: BarItem {
  case picker, blocker, tools
  case added(InstalledExtension)

  static var all: [BrowserBarItem] {
    [.picker] + (UBlock.shared.sites == nil ? [] : [.blocker]) + ExtensionBridge.shared.withButtons.map(Self.added)
      + [.tools]
  }

  static func all(in session: BrowserSession, on tab: BrowserTab) -> [BrowserBarItem] {
    all.filter { item in
      switch item {
      case .picker: session.picker != nil
      case .blocker: ExtensionBridge.shared.sees(StoreExtension.ublock, tab)
      case .added(let item): ExtensionBridge.shared.sees(item.id, tab)
      case .tools: true
      }
    }
  }

  var id: String {
    switch self {
    case .picker: "picker"
    case .blocker: StoreExtension.ublock
    case .tools: "tools"
    case .added(let item): item.id
    }
  }

  var slots: Int { if case .picker = self { 2 } else { 1 } }

  var isExtension: Bool { addedExtension != nil }

  var addedExtension: InstalledExtension? { if case .added(let item) = self { item } else { nil } }

  var row: SwitchRow {
    let isOn = BrowserBarChoices.shared.choices.shows(id)

    return switch self {
    case .picker:
      SwitchRow(
        id: id, name: "Pick and capture", about: "In a chat's browser", isOn: isOn, mark: .symbol("cursorarrow.rays"))
    case .blocker:
      SwitchRow(
        id: id, name: "Ad blocker", about: "Turns uBlock off for one site", isOn: isOn,
        mark: .symbol("shield.lefthalf.filled"))
    case .tools:
      SwitchRow(id: id, name: "Developer tools", about: nil, isOn: isOn, mark: .symbol("wrench.and.screwdriver"))
    case .added(let item):
      SwitchRow(
        id: id, name: item.name, about: nil, isOn: isOn,
        mark: item.icon.map(SwitchRow.Mark.image) ?? .symbol("puzzlepiece.extension"))
    }
  }
}

@Observable
final class BrowserBarChoices {
  static let shared = BrowserBarChoices()

  private static let key = "browser.bar"

  var choices: BarChoices {
    didSet { UserDefaults.standard.set(try? JSONEncoder().encode(choices), forKey: Self.key) }
  }

  private init() {
    choices =
      UserDefaults.standard.data(forKey: Self.key).flatMap { try? JSONDecoder().decode(BarChoices.self, from: $0) }
      ?? BarChoices()
  }
}
