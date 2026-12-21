import AppKit
import SwiftUI
import UserNotifications
import VisorKit

struct NotificationsBell: View {
  @Environment(AppModel.self) private var app
  @State private var shown = false
  @State private var cleared: Set<String> = []
  #if DEBUG
    @State private var place: CGRect = .zero
  #endif

  var body: some View {
    let notices = app.dashboard?.notices(clearing: cleared) ?? []

    Button {
      shown.toggle()
    } label: {
      Image(systemName: "bell")
        .frame(width: 30, height: 30)
        .overlay(alignment: .topTrailing) {
          if !notices.isEmpty { CountBadge(count: notices.count).fixedSize().offset(x: 4, y: -4) }
        }
    }
    .hint("Notifications")
    .accessibilityValue(notices.isEmpty ? "" : "\(notices.count) updates")
    .anchoredPopover(isPresented: $shown, arrowEdge: .top) {
      NotificationsInbox(notices: notices, cleared: $cleared) { shown = false }
    }
    #if DEBUG
      // oxlint-disable-next-line visor/comments -- launch argument read by screenshot capture; moving an anchor closes its popover
      // For screenshots: `-VisorShow notifications` opens the list once the dashboard has loaded and the bell has
      // held still a moment, since a capture resizes the window and moving the bell closes its popover.
      .onGeometryChange(for: CGRect.self) {
        $0.frame(in: .global)
      } action: {
        place = $0
      }
      .task(id: Showing(loaded: app.dashboard != nil, place: place)) {
        guard app.dashboard != nil, DemoMode.panel == "notifications" else { return }

        try? await Task.sleep(for: .seconds(1))

        if !Task.isCancelled { shown = true }
      }
    #endif
  }
}

#if DEBUG
  private struct Showing: Equatable {
    let loaded: Bool
    let place: CGRect
  }
#endif

private struct NotificationsInbox: View {
  @Environment(AppModel.self) private var app
  let notices: [TaskNotice]
  @Binding var cleared: Set<String>
  let close: () -> Void
  @State private var highlighted: String?
  @State private var clearing = false

  var body: some View {
    PopoverPanel(width: PopoverWidth.rich) {
      PopoverHeading("Notifications", note: notices.isEmpty ? nil : "\(notices.count)") {
        if !notices.isEmpty {
          Button("Clear All") { clear(notices.map(\.id)) }
            .buttonStyle(.plain)
            .font(.system(size: 12, weight: .medium))
            .foregroundStyle(Palette.accent)
            .disabled(clearing)
        }
      }

      if notices.isEmpty {
        PopoverNote("No task updates right now.")
      } else {
        ForEach(notices) { notice in
          let lines = NoticeLines(notice, app: app)

          PopoverRow(lines.title, detail: lines.detail, highlighted: highlighted == notice.id) {
            open(notice)
          } lead: {
            NoticeMark(mark: lines.mark)
          }
          .help("\(lines.title): \(lines.detail)")
          .itemActions {
            Button("Open", systemImage: "arrow.up.forward.app") { open(notice) }
            Divider()
            Button("Clear", systemImage: "xmark.circle", role: .destructive) { clear([notice.id]) }
          }
        }
      }

      PopoverSeparator()

      SystemAlertsRow()
    }
    .popoverKeys(notices.map(\.id), highlighted: $highlighted) { id in
      if let notice = notices.first(where: { $0.id == id }) { open(notice) }
    }
    .onDeleteCommand { if let highlighted { clear([highlighted]) } }
  }

  private func open(_ notice: TaskNotice) {
    close()
    app.show([.conversation(notice.target.ticket)])
  }

  private func clear(_ ids: [String]) {
    guard let client = app.client else { return }

    clearing = true

    Task {
      do {
        cleared.formUnion(try await client.clearNotices(ids))
      } catch {
        app.failure = "Couldn't clear the notifications: \(error.localizedDescription)"
      }

      clearing = false
    }
  }
}

@MainActor
private struct NoticeLines {
  enum Mark {
    case need(NeedRow)
    case ticket(Ticket)
    case status(TicketStatus)
  }

  let title: String
  let detail: String
  let mark: Mark

  init(_ notice: TaskNotice, app: AppModel) {
    let key = notice.target.ticket
    let ticket = app.dashboard?.tickets.first { $0.key == key }

    if let need = app.live.needs.rows.first(where: { $0.instance == nil && $0.conversation == key }) {
      title = need.title
      detail = need.subtitle
      mark = .need(need)
    } else if let ticket, JiraKey.matches(key) {
      title = ticket.summary
      detail = notice.title
      mark = .ticket(ticket)
    } else {
      title = notice.title
      detail = notice.detail
      mark = ticket.map { .ticket($0) } ?? .status(notice.status)
    }
  }
}

private struct NoticeMark: View {
  let mark: NoticeLines.Mark

  var body: some View {
    switch mark {
    case .need(let row): NeedIcon(row: row)
    case .ticket(let ticket): StatusIcon(ticket: ticket)
    case .status(let status): StatusIcon(status: status)
    }
  }
}

enum SystemAlerts {
  // oxlint-disable-next-line visor/comments -- macOS keeps alert permission in System Settings
  /// Notifications in System Settings, where macOS keeps whether Visor may show alerts.
  static let settings = MacPermissionInfo.all.first { $0.id == Permission.notifications }.flatMap {
    URL(string: $0.pane)
  }
}

private struct SystemAlertsRow: View {
  @State private var status: UNAuthorizationStatus?

  var body: some View {
    PopoverRow("System alerts", detail: "Show alerts while Visor is in the background.", action: change) {
      Image(systemName: "bell.badge").font(.system(size: 14)).foregroundStyle(Palette.muted)
    } trailing: {
      Text(words).font(.system(size: 12.5)).foregroundStyle(status == .denied ? Palette.yellow : Palette.dim)
    }
    .help(status == .notDetermined ? "Allow alerts" : "Open Notifications in System Settings")
    .task { await read() }
  }

  private var words: String {
    switch status {
    case .authorized, .provisional: "On"
    case .denied: "Off"
    case .notDetermined: "Allow"
    default: ""
    }
  }

  private func change() {
    guard status == .notDetermined else {
      if let url = SystemAlerts.settings { NSWorkspace.shared.open(url) }

      return
    }

    Task {
      await Notifications.requestPermission()
      await read()
    }
  }

  private func read() async {
    status = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
  }
}
