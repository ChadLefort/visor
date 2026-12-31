import SwiftUI
import VisorKit

struct LinkedPill: View {
  @Environment(ConversationModel.self) private var model
  @Environment(\.barControlHeight) private var height
  let items: LinkedItems
  @Binding var sheet: LinkedSheet?

  var body: some View {
    let key = items.jiraKeys.first
    let pull = items.shownPull

    HStack(spacing: 0) {
      Button {
        sheet = .menu
      } label: {
        Image(systemName: "link").font(.system(size: 12, weight: .medium)).foregroundStyle(Palette.muted)
          .padding(.leading, 3)
      }
      .accessibilityLabel("Linked")
      .help("Everything linked to this conversation")

      if let key {
        PillDivider()
        ticketButton(key)
      }

      if let pull {
        PillDivider()
        pullButton(pull)
      }

      if key == nil, pull == nil, let name = firstName {
        PillDivider()
        Button(name) { sheet = .menu }
      }

      PillDivider()

      Button {
        sheet = .menu
      } label: {
        HStack(spacing: 4) {
          Text(items.count, format: .number).monospacedDigit()
          Image(systemName: "chevron.down").font(.system(size: 9, weight: .semibold))
        }
        .foregroundStyle(Palette.muted)
        .padding(.trailing, 3)
      }
      .accessibilityLabel("\(items.count) linked")
    }
    .buttonStyle(PillButtonStyle())
    .font(.desk(.body, weight: .medium))
    .foregroundStyle(Palette.text)
    .lineLimit(1)
    .frame(height: height)
    .clipShape(.capsule)
    .controlGlass(in: .capsule, tint: sheet == nil ? nil : Palette.accent.opacity(0.3))
    .fixedSize()
    .anchoredPopover(item: $sheet, arrowEdge: .bottom) { shown in
      Group {
        switch shown {
        case .menu: LinkedMenu(items: items, sheet: $sheet)
        case .checks: checks
        case .picker: ChatLinkPicker()
        case .vm: if let folder = items.vmFolder { VmPanel(folder: folder) { sheet = nil } }
        }
      }
      .environment(model)
    }
  }

  private var firstName: String? { items.todos.first?.title ?? items.events.first?.title }

  private func ticketButton(_ key: String) -> some View {
    let status = items.issue(key).map(items.status)

    return Button {
      items.openTicket(key)
    } label: {
      HeaderMark(.jira, tint: status?.color)
    }
    .accessibilityLabel([key, status?.label].compactMap(\.self).joined(separator: ", "))
    .help(status.map { "Open \(key) · \($0.label)" } ?? "Open \(key)")
    .itemActions {
      if let url = items.jiraURL(key) {
        Button("Open in Jira", systemImage: "safari") { items.openURL(url) }
        Button("Copy link", systemImage: "link") { Clipboard.copy(url) }
      }

      Button("Copy key", systemImage: "doc.on.doc") { Clipboard.copy(key) }
    }
  }

  private func pullButton(_ pull: PullRequest) -> some View {
    let detail = items.detail(pull)?.pull
    let status = detail.map(items.status)

    return HStack(spacing: 0) {
      Button {
        items.open(pull)
      } label: {
        HeaderMark(.github, tint: status?.color)
      }
      .accessibilityLabel([pull.number.issueReference, status?.label].compactMap(\.self).joined(separator: ", "))
      .help(status.map { "Open the pull request · \($0.label)" } ?? "Open the pull request")
      .itemActions {
        if let page = items.page(pull) {
          Button("Open", systemImage: "arrow.right") { items.app.path.append(page) }
        }

        if let url = URL(string: pull.url) {
          Button("Open in browser", systemImage: "safari") { items.openURL(url) }
          Button("Copy link", systemImage: "link") { Clipboard.copy(url) }
        }
      }

      if let detail {
        PillDivider()

        Button {
          sheet = .checks
        } label: {
          CheckGlyph(state: detail.checks, size: 13)
        }
        .accessibilityLabel("Checks, \(detail.checks.label)")
        .help("The pull request's checks")
      }
    }
  }

  @ViewBuilder private var checks: some View {
    if let pull = items.shownPull, let detail = items.detail(pull) {
      PullChecksView(repository: detail.pull.repository, checks: detail.checks) { await items.refresh(pull) }
        .frame(width: 960, height: 600)
    }
  }
}

struct HeaderMark: View {
  let mark: BrandMark
  let tint: Color?

  init(_ mark: BrandMark, tint: Color? = nil) {
    self.mark = mark
    self.tint = tint
  }

  var body: some View {
    mark.image.resizable().scaledToFit().frame(width: 15, height: 15)
      .foregroundStyle(tint ?? Palette.muted)
  }
}

struct StatusDot: View {
  let status: LinkedStatus

  init(_ status: LinkedStatus) { self.status = status }

  var body: some View { Circle().fill(status.color).frame(width: 7, height: 7) }
}

private struct PillDivider: View {
  var body: some View { Rectangle().fill(Palette.text.opacity(0.12)).frame(width: 1, height: 14) }
}

private struct PillButtonStyle: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View { Cell(configuration: configuration) }

  private struct Cell: View {
    let configuration: Configuration
    @State private var hovering = false

    var body: some View {
      configuration.label
        .padding(.horizontal, 8)
        .frame(maxHeight: .infinity)
        .background(Palette.text.opacity(configuration.isPressed ? 0.12 : hovering ? 0.07 : 0))
        .contentShape(.rect)
        .onHover { hovering = $0 }
    }
  }
}
