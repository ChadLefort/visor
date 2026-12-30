import SwiftUI
import VisorKit

struct LinkPicker: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let offer: LinkOffer
  let client: VisorClient?
  let rules: LinkRules
  let change: (LinkChoice, Bool) async -> Bool
  @State private var query = ""
  @State private var search = LinkSearchModel()
  @State private var pending: [String: Bool] = [:]

  var body: some View {
    let groups = LinkGroup.all(offer, query: query, found: search.found(offer, projects: app.dashboard?.projects))

    picker(groups, rules: shown)
      .task(id: query) { await search.run(query, offer: offer, client: client) }
      .onChange(of: rules.linked) { _, linked in
        pending = pending.filter { linked.contains($0.key) != $0.value }
      }
  }

  #if os(macOS)
    private func picker(_ groups: [LinkGroup], rules: LinkRules) -> some View {
      LinkPopover(
        prompt: offer.prompt, query: $query, groups: groups, rules: rules, searching: search.searching(query),
        problem: search.problem, tap: tap)
    }
  #else
    private func picker(_ groups: [LinkGroup], rules: LinkRules) -> some View {
      NavigationStack {
        List {
          ForEach(groups) { group in
            Section(group.name) {
              ForEach(group.items) { choice in
                Button {
                  tap(choice)
                } label: {
                  LinkRow(choice: choice, linked: rules.isLinked(choice), offered: true)
                }
                .disabled(rules.isDisabled(choice))
              }
            }
            .listRowBackground(Palette.panel)
          }
        }
        .overlay {
          if groups.isEmpty {
            if search.searching(query) {
              LoadingRing(tint: Palette.dim)
            } else if let problem = search.problem {
              ContentUnavailableView(
                "Can't search", systemImage: "exclamationmark.triangle", description: Text(problem))
            } else {
              ContentUnavailableView("Nothing matches", systemImage: "magnifyingglass")
            }
          }
        }
        .scrollContentBackground(.hidden)
        .searchBar { SearchField(offer.prompt, text: $query) }
        .navigationTitle("Link")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
          ToolbarItem(placement: .topBarTrailing) {
            Button("Done", systemImage: "checkmark") { dismiss() }.glassButton(prominent: true)
          }
        }
      }
      .drawer()
      .presentationDragIndicator(.visible)
      .failureAlert()
    }
  #endif

  private var shown: LinkRules {
    var rules = rules

    for (id, linked) in pending {
      if linked { rules.linked.insert(id) } else { rules.linked.remove(id) }
    }

    return rules
  }

  private func tap(_ choice: LinkChoice) {
    let before = shown
    let after = before.tapped(choice)
    let changed = before.linked.symmetricDifference(after)

    for id in changed { pending[id] = after.contains(id) }

    Task {
      if await !change(choice, !before.isLinked(choice)) {
        for id in changed { pending[id] = nil }
      }
    }
  }
}

struct LinkRow: View {
  let choice: LinkChoice
  let linked: Bool
  var offered = false

  var body: some View {
    let title = offered ? choice.title : choice.linkedTitle

    HStack(spacing: 12) {
      RowIcon(symbol: choice.kind.symbol, mark: choice.kind.mark)

      VStack(alignment: .leading, spacing: 3) {
        HStack(spacing: 6) {
          if let code = choice.code { Text(code).font(.mono(13)).foregroundStyle(Palette.muted) }
          if !title.isEmpty { Text(title).foregroundStyle(Palette.text) }
        }
        .lineLimit(1)

        if let status = choice.status {
          StagePill(label: status.label, stage: status.stage)
        } else if let detail = choice.detail {
          Text(detail).font(.caption).foregroundStyle(Palette.dim).lineLimit(1)
        }
      }

      Spacer(minLength: 8)

      if linked {
        Image(systemName: "checkmark").font(.body.weight(.semibold)).foregroundStyle(Palette.accent)
          .accessibilityHidden(true)
      }
    }
    .contentShape(.rect)
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(linked ? .isSelected : [])
  }
}

extension LinkChoice {
  var code: String? {
    switch self {
    case .ticket(let ticket): ticket.key
    case .pull(let pull): pull.name
    default: nil
    }
  }

  var title: String {
    switch self {
    case .todo(let todo): todo.title
    case .event(let event): event.title
    case .chat(let chat): chat.summary
    case .ticket(let ticket): ticket.summary
    case .pull(let pull): pull.title
    case .project(let project): project.name
    case .url(let url): "Link \(url)"
    }
  }

  var linkedTitle: String {
    if case .url(let url) = self { url } else { title }
  }

  var status: (label: String, stage: String)? {
    switch self {
    case .ticket(let ticket):
      ticket.status.map { ($0, JiraBoard.stage(status: $0, category: ticket.statusCategory)) }
    case .pull(let pull): pull.status.map { ($0.label, $0.stage) }
    default: nil
    }
  }

  var detail: String? {
    switch self {
    case .todo(let todo): todo.due?.formatted(date: .abbreviated, time: .shortened)
    case .event(let event): event.starts.map { EventWhen.text(start: $0, end: nil, allDay: event.allDay) }
    case .chat(let chat): [chat.place, ISO8601.date(chat.updatedAt)?.ago].compactMap { $0 }.joined(separator: " · ")
    case .project(let project): project.path
    case .ticket, .pull, .url: nil
    }
  }
}

extension LinkKind {
  var mark: BrandMark? {
    switch self {
    case .ticket: .jira
    case .pull: .github
    default: nil
    }
  }
}
