import SwiftUI
import VisorKit

struct PanePickerResults {
  private static let recentRows = 6
  private static let kept: Set<PaletteSection.Kind> = [
    .chats, .tickets, .linked, .archived, .projects, .places, .jira, .github,
  ]

  let app: AppModel
  let pane: PhonePane
  let query: String
  let search: PaletteSearch

  var sections: [PaletteSection] {
    guard !query.isEmpty else {
      return recent.isEmpty ? [] : [PaletteSection(kind: .recentChats, entries: recent)]
    }

    return PaletteResults(app: app, query: query, search: search, only: Self.kept).sections
  }

  private var recent: [PaletteEntry] {
    let open = app.panes.panes.map(\.route)
    let chats = (app.dashboard?.conversations ?? []).filter {
      !$0.isArchived && !open.contains(.conversation($0.key))
    }

    return chats.newestFirst.prefix(Self.recentRows).map { item in
      PaletteEntry(
        id: "recent:\(item.key)", label: item.summary,
        detail: item.shownKey ?? app.project(at: item.repository)?.name ?? "Chat", mark: .status(item)
      ) {
        app.showConversation(item.key)
      }
    }
  }
}

struct PanePickerRows: View {
  let sections: [PaletteSection]
  let query: String
  var inset: CGFloat = 4
  var current: String?
  let pick: (() -> Void) -> Void

  var body: some View {
    if sections.isEmpty, !query.isEmpty {
      Text("Nothing matches \(query)").font(.subheadline).foregroundStyle(Palette.dim)
        .padding(.horizontal, inset)
        .padding(.vertical, 4)
    }

    ForEach(sections, id: \.title) { section in
      VStack(alignment: .leading, spacing: 0) {
        Text(section.title)
          .font(.footnote.weight(.semibold))
          .foregroundStyle(Palette.muted)
          .padding(.horizontal, inset)
          .padding(.bottom, 4)
          .accessibilityAddTraits(.isHeader)

        if let note = section.note {
          Text(note).font(.subheadline).foregroundStyle(Palette.dim)
            .padding(.horizontal, inset)
            .padding(.vertical, 4)
        }

        ForEach(section.entries) { entry in
          Button {
            pick(entry.run)
          } label: {
            row(entry)
          }
          .buttonStyle(.plain)
        }
      }
    }
  }

  private func row(_ entry: PaletteEntry) -> some View {
    HStack(spacing: 12) {
      mark(entry).frame(width: 22)
      Text(entry.litLabel ?? AttributedString(entry.label)).foregroundStyle(Palette.text).lineLimit(1)
      Spacer(minLength: 8)

      if let detail = entry.detail {
        Text(detail).font(.footnote).foregroundStyle(Palette.muted).lineLimit(1)
      }
    }
    .padding(.horizontal, inset)
    .frame(minHeight: 44)
    .background(entry.id == current ? Palette.panelLight : .clear)
    .contentShape(.rect)
  }

  @ViewBuilder
  private func mark(_ entry: PaletteEntry) -> some View {
    if let instance = entry.instance {
      InstanceBadge(instance: instance, size: 22)
    } else {
      switch entry.mark {
      case .project(let project): ProjectIcon(project: project)
      case .brand(let brand): brand.tabIcon.foregroundStyle(Palette.muted)
      case .symbol(let symbol): Image(systemName: symbol).foregroundStyle(Palette.muted)
      case .status, nil: Image(systemName: "bubble.left").foregroundStyle(Palette.muted)
      }
    }
  }
}
