import SwiftUI
import VisorKit

/// The one way to link anything, as the web's link picker is: a search over whatever its place can
/// link, its suggestions before anything is typed, a section per kind, and a tap on a row that links
/// or takes it off while the sheet stays open.
struct LinkPicker: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let offer: LinkOffer
  /// Who the searches go to: this Visor, or the linked one a conversation is on.
  let client: VisorClient?
  let rules: LinkRules
  /// Links one or takes it off, answering whether it worked.
  let change: (LinkChoice, Bool) async -> Bool
  @State private var query = ""
  @State private var search = LinkSearchModel()
  /// What a tap changed, by id, until the place shows it or the change fails.
  @State private var pending: [String: Bool] = [:]

  var body: some View {
    let groups = LinkGroup.all(offer, query: query, found: search.found(offer, projects: app.dashboard?.projects))
    let rules = shown

    NavigationStack {
      List {
        ForEach(groups) { group in
          Section(group.name) {
            ForEach(group.items) { choice in
              Button {
                tap(choice)
              } label: {
                LinkRow(choice: choice, linked: rules.isLinked(choice))
              }
              .disabled(rules.isDisabled(choice))
            }
          }
          .listRowBackground(Palette.panel)
        }
      }
      .overlay {
        if groups.isEmpty {
          if search.searching {
            ProgressView().tint(Palette.dim)
          } else if let problem = search.problem {
            ContentUnavailableView("Can't search", systemImage: "exclamationmark.triangle", description: Text(problem))
          } else {
            ContentUnavailableView("Nothing matches", systemImage: "magnifyingglass")
          }
        }
      }
      // Clear, so the sheet's glass shows as other sheets' does.
      .scrollContentBackground(.hidden)
      .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: offer.prompt)
      .textInputAutocapitalization(.never)
      .autocorrectionDisabled()
      .navigationTitle("Link")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .topBarTrailing) {
          Button("Done", systemImage: "checkmark") { dismiss() }.buttonStyle(.glassProminent)
        }
      }
      .task(id: query) { await search.run(query, offer: offer, client: client) }
      .onChange(of: self.rules.linked) { _, linked in
        pending = pending.filter { linked.contains($0.key) != $0.value }
      }
    }
    .presentationDetents([.medium, .large])
    .presentationDragIndicator(.visible)
    .failureAlert()
  }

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

/// A row: the kind's icon, a ticket's key or pull request's name before its title, where it stands
/// or when it is under that, and a checkmark once it's linked.
struct LinkRow: View {
  let choice: LinkChoice
  let linked: Bool

  var body: some View {
    HStack(spacing: 12) {
      TintedIcon(symbol: choice.kind.symbol, tint: choice.kind.tint)

      VStack(alignment: .leading, spacing: 3) {
        HStack(spacing: 6) {
          if let code { Text(code).font(.mono(13)).foregroundStyle(Palette.muted) }
          if !title.isEmpty { Text(title).foregroundStyle(Palette.text) }
        }
        .lineLimit(1)

        aside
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

  private var code: String? {
    switch choice {
    case .ticket(let ticket): ticket.key
    case .pull(let pull): pull.name
    default: nil
    }
  }

  private var title: String {
    switch choice {
    case .todo(let todo): todo.title
    case .event(let event): event.title
    case .chat(let chat): chat.summary
    case .ticket(let ticket): ticket.summary
    case .pull(let pull): pull.title
    case .project(let project): project.name
    case .url(let url): "Link \(url)"
    }
  }

  @ViewBuilder
  private var aside: some View {
    switch choice {
    case .ticket(let ticket):
      if let status = ticket.status {
        StagePill(label: status, stage: JiraBoard.stage(status: status, category: ticket.statusCategory))
      }
    case .pull(let pull):
      if let status = pull.status { StagePill(label: status.label, stage: status.stage) }
    case .todo(let todo):
      if let due = todo.due { detail(due.formatted(date: .abbreviated, time: .shortened)) }
    case .event(let event):
      if let start = event.starts { detail(EventWhen.text(start: start, end: nil, allDay: event.allDay)) }
    case .chat(let chat):
      detail([chat.place, ISO8601.date(chat.updatedAt)?.ago].compactMap { $0 }.joined(separator: " · "))
    case .project(let project): detail(project.path)
    case .url: EmptyView()
    }
  }

  private func detail(_ text: String) -> some View {
    Text(text).font(.caption).foregroundStyle(Palette.dim).lineLimit(1)
  }
}

extension LinkKind {
  /// The colour a linked item of this kind shows in, in the picker and on a chat's details alike.
  var tint: Color {
    switch self {
    case .todo: Palette.green
    case .event: Palette.red
    case .chat, .ticket: Palette.blue
    case .pull: Palette.purple
    case .project: Palette.orange
    case .url: Palette.cyan
    }
  }
}
