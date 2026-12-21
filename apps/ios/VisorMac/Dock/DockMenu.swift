import AppKit
import VisorKit

final class DockMenu: NSObject {
  static let shared = DockMenu()

  private static let recentLimit = 8
  private static let titleLimit = 56

  func build(app: AppModel) -> NSMenu {
    let menu = NSMenu(title: "Visor")
    let available =
      !app.signedOut && !app.localBackend.busy && !app.localBackend.stopped && app.localBackend.failure == nil

    let newChat = NSMenuItem(title: "New Chat", action: #selector(startNewChat(_:)), keyEquivalent: "")

    newChat.target = self
    newChat.isEnabled = available
    menu.addItem(newChat)

    if available, let dashboard = app.dashboard {
      let recent = Self.recentChats(from: dashboard)

      if !recent.isEmpty {
        menu.addItem(.separator())
        menu.addItem(.sectionHeader(title: "Recent Chats"))

        for ticket in recent {
          let item = NSMenuItem(title: Self.label(for: ticket), action: #selector(openChat(_:)), keyEquivalent: "")

          item.target = self
          item.representedObject = ticket.key
          menu.addItem(item)
        }
      }
    }

    return menu
  }

  static func recentChats(from dashboard: Dashboard, limit: Int = recentLimit) -> [Ticket] {
    var seen = Set<String>()
    var ordered: [Ticket] = []

    func append(_ ticket: Ticket?) {
      guard let ticket, !ticket.isArchived, seen.insert(ticket.key).inserted else { return }

      ordered.append(ticket)
    }

    for ticket in dashboard.running { append(ticket) }

    if let sections = dashboard.sections {
      let chatsFirst = sections.filter { $0.id == Dashboard.Section.chats }
      let rest = sections.filter { $0.id != Dashboard.Section.chats }

      for section in chatsFirst + rest {
        for key in section.keys { append(dashboard.conversation(key)) }
      }
    }

    for ticket in dashboard.conversations { append(ticket) }

    return Array(ordered.prefix(limit))
  }

  private static func label(for ticket: Ticket) -> String {
    let raw = ticket.summary.trimmingCharacters(in: .whitespacesAndNewlines)
    let title = raw.isEmpty ? ticket.key : raw

    guard title.count > titleLimit else { return title }

    return String(title.prefix(titleLimit - 1)) + "…"
  }

  @objc private func startNewChat(_ sender: Any?) {
    MainWindowOpener.show()
    AppModel.shared.compose = NewChatRequest()
  }

  @objc private func openChat(_ sender: NSMenuItem) {
    guard let key = sender.representedObject as? String else { return }

    MainWindowOpener.show()
    AppModel.shared.showConversation(key)
  }
}
